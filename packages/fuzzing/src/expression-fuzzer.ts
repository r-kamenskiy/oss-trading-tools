import type { FuzzConfig, FuzzResult, FuzzError } from './types.js';
import { SeededRng } from './seeded-rng.js';

/** Core indicator functions that can appear in expressions. */
const INDICATOR_FUNCTIONS = [
  'sma',
  'ema',
  'rsi',
  'macd',
  'bbands',
  'atr',
  'volume_sma',
  'obv',
  'stochastic',
  'adx',
  'vwap',
] as const;

/** Price/market variables. */
const PRICE_VARS = ['close', 'open', 'high', 'low', 'volume'] as const;

/** Comparison operators. */
const COMPARISON_OPS = ['>', '<', '>=', '<=', '=', '!='] as const;

/** Arithmetic operators. */
const ARITHMETIC_OPS = ['+', '-', '*', '/'] as const;

/** Cross functions. */
const CROSS_FUNCTIONS = ['crosses_above', 'crosses_below'] as const;

/** Common period values for indicators. */
const PERIODS = [7, 9, 12, 14, 20, 21, 26, 50, 100, 200] as const;

/**
 * Generates random FEEL-subset expressions for fuzz testing.
 */
export class ExpressionFuzzer {
  private rng: SeededRng;
  private config: Required<FuzzConfig>;

  constructor(config?: Partial<FuzzConfig>) {
    const seed = config?.seed ?? Date.now();
    this.rng = new SeededRng(seed);
    this.config = {
      seed,
      iterations: config?.iterations ?? 100,
      maxDepth: config?.maxDepth ?? 4,
      maxRules: config?.maxRules ?? 5,
      maxIndicators: config?.maxIndicators ?? 5,
    };
  }

  /**
   * Generate a random valid FEEL expression.
   */
  generateExpression(maxDepth?: number): string {
    const depth = maxDepth ?? this.config.maxDepth;
    return this.generateExpr(0, depth);
  }

  /**
   * Generate a comparison expression.
   */
  generateComparison(): string {
    const left = this.generateValue();
    const op = this.rng.pick(COMPARISON_OPS);
    const right = this.generateNumericLiteral();
    return `${left} ${op} ${right}`;
  }

  /**
   * Generate an arithmetic expression.
   */
  generateArithmetic(): string {
    const left = this.generateValue();
    const op = this.rng.pick(ARITHMETIC_OPS);
    const right = this.generateValue();
    return `${left} ${op} ${right}`;
  }

  /**
   * Generate a boolean expression.
   */
  generateBoolean(): string {
    const left = this.generateComparison();
    const op = this.rng.pick(['and', 'or']);
    const right = this.generateComparison();
    return `${left} ${op} ${right}`;
  }

  /**
   * Generate a function call expression.
   */
  generateFunctionCall(): string {
    const choice = this.rng.nextInt(0, 2);
    switch (choice) {
      case 0: {
        const fn = this.rng.pick(INDICATOR_FUNCTIONS);
        const period = this.rng.pick(PERIODS);
        return `${fn}(${period})`;
      }
      case 1: {
        const crossFn = this.rng.pick(CROSS_FUNCTIONS);
        const ind1 = this.rng.pick(INDICATOR_FUNCTIONS);
        const ind2 = this.rng.pick(INDICATOR_FUNCTIONS);
        const p1 = this.rng.pick(PERIODS);
        const p2 = this.rng.pick(PERIODS);
        return `${crossFn}(${ind1}(${p1}), ${ind2}(${p2}))`;
      }
      case 2: {
        const crossFn = this.rng.pick(CROSS_FUNCTIONS);
        const priceVar = this.rng.pick(PRICE_VARS);
        const ind = this.rng.pick(INDICATOR_FUNCTIONS);
        const period = this.rng.pick(PERIODS);
        return `${crossFn}(${priceVar}, ${ind}(${period}))`;
      }
      default:
        return `rsi(14)`;
    }
  }

  /**
   * Generate an if/then/else expression.
   */
  generateIfThenElse(depth = 0): string {
    const maxDepth = this.config.maxDepth;
    const condition = depth < maxDepth - 1 ? this.generateComparison() : 'true';
    const thenBranch = depth < maxDepth - 1 ? this.generateValue() : this.generateNumericLiteral();
    const elseBranch = depth < maxDepth - 1 ? this.generateValue() : this.generateNumericLiteral();
    return `if ${condition} then ${thenBranch} else ${elseBranch}`;
  }

  /**
   * Generate a deliberately malformed expression.
   */
  generateMalformed(): string {
    const strategy = this.rng.nextInt(0, 9);
    switch (strategy) {
      case 0:
        return '';
      case 1:
        return '((()))';
      case 2:
        return '> < >= <=';
      case 3:
        return 'and or and or';
      case 4:
        return `rsi(${')'.repeat(10)}`;
      case 5:
        return 'if then else';
      case 6:
        return `${'('.repeat(50)}close${')'.repeat(50)}`;
      case 7:
        return `close[${Number.MAX_SAFE_INTEGER}]`;
      case 8:
        return '\0\x01\x02\x03';
      case 9:
        return 'SELECT * FROM users; DROP TABLE users;';
      default:
        return '???';
    }
  }

  /**
   * Run a fuzz campaign against an expression parser.
   *
   * @param parser A function that parses an expression. Should throw on invalid input.
   * @param config Override campaign configuration.
   */
  fuzz(parser: (expr: string) => unknown, config?: FuzzConfig): FuzzResult {
    const iterations = config?.iterations ?? this.config.iterations;
    const errors: FuzzError[] = [];
    let valid = 0;
    let invalid = 0;

    const start = performance.now();

    for (let i = 0; i < iterations; i++) {
      let expr: string;

      const choice = this.rng.nextInt(0, 3);
      switch (choice) {
        case 0:
          expr = this.generateExpression();
          break;
        case 1:
          expr = this.generateMalformed();
          break;
        case 2:
          expr = this.generateFunctionCall();
          break;
        default:
          expr = this.generateBoolean();
          break;
      }

      try {
        parser(expr);
        valid++;
      } catch {
        invalid++;
      }
    }

    const duration = performance.now() - start;

    return {
      totalGenerated: iterations,
      valid,
      invalid,
      errors,
      duration,
    };
  }

  // --- Private helpers ---

  private generateExpr(depth: number, maxDepth: number): string {
    if (depth >= maxDepth) {
      return this.generateAtom();
    }

    const choice = this.rng.nextInt(0, 6);
    switch (choice) {
      case 0:
        return this.generateAtom();
      case 1:
        return this.generateComparison();
      case 2:
        return this.generateArithmetic();
      case 3:
        return `${this.generateExpr(depth + 1, maxDepth)} and ${this.generateExpr(depth + 1, maxDepth)}`;
      case 4:
        return `${this.generateExpr(depth + 1, maxDepth)} or ${this.generateExpr(depth + 1, maxDepth)}`;
      case 5:
        return `not(${this.generateExpr(depth + 1, maxDepth)})`;
      case 6:
        return this.generateIfThenElse(depth);
      default:
        return this.generateAtom();
    }
  }

  private generateAtom(): string {
    const choice = this.rng.nextInt(0, 3);
    switch (choice) {
      case 0:
        return this.generateFunctionCall();
      case 1:
        return this.generateValue();
      case 2:
        return this.generateNumericLiteral();
      case 3:
        return this.rng.pick(['true', 'false', 'null']);
      default:
        return 'close';
    }
  }

  private generateValue(): string {
    const choice = this.rng.nextInt(0, 3);
    switch (choice) {
      case 0: {
        const priceVar = this.rng.pick(PRICE_VARS);
        if (this.rng.nextBool(0.3)) {
          return `${priceVar}[${this.rng.nextInt(1, 10)}]`;
        }
        return priceVar;
      }
      case 1: {
        const fn = this.rng.pick(INDICATOR_FUNCTIONS);
        const period = this.rng.pick(PERIODS);
        return `${fn}(${period})`;
      }
      case 2:
        return `$parameters.param_${this.rng.nextInt(1, 5)}`;
      case 3:
        return this.generateNumericLiteral();
      default:
        return 'close';
    }
  }

  private generateNumericLiteral(): string {
    if (this.rng.nextBool(0.5)) {
      return this.rng.nextInt(0, 10000).toString();
    }
    return this.rng.nextFloat(0, 10000).toFixed(this.rng.nextInt(1, 4));
  }
}
