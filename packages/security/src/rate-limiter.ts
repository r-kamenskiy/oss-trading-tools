import type { RateLimitConfig, RateLimitState } from './types.js';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * Default rate limit configuration.
 */
export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  maxActionsPerTick: 5,
  maxActionsPerMinute: 60,
  maxActionsPerHour: 500,
  maxOrdersPerDay: 1000,
  circuitBreaker: {
    enabled: true,
    maxConsecutiveErrors: 5,
    cooldownSeconds: 60,
    maxLossBeforeHalt: 10,
  },
};

/**
 * Rate limiter with time-window tracking and circuit breaker logic.
 */
export class RateLimiter {
  private config: RateLimitConfig;
  private state: RateLimitState;

  constructor(config?: Partial<RateLimitConfig>) {
    this.config = {
      ...DEFAULT_RATE_LIMIT_CONFIG,
      ...config,
      circuitBreaker: {
        ...DEFAULT_RATE_LIMIT_CONFIG.circuitBreaker,
        ...(config?.circuitBreaker ?? {}),
      },
    };

    const now = Date.now();
    this.state = {
      tickActions: 0,
      minuteActions: 0,
      hourActions: 0,
      dayOrders: 0,
      consecutiveErrors: 0,
      circuitOpen: false,
      circuitOpenedAt: undefined,
      lastResetMinute: this.minuteBucket(now),
      lastResetHour: this.hourBucket(now),
      lastResetDay: this.dayBucket(now),
    };
  }

  /**
   * Check whether an action can be executed right now.
   */
  canExecute(now?: number): { allowed: boolean; reason?: string } {
    const ts = now ?? Date.now();
    this.maybeResetWindows(ts);

    // Circuit breaker check
    if (this.isCircuitOpen(ts)) {
      return {
        allowed: false,
        reason: 'Circuit breaker is open — too many consecutive errors',
      };
    }

    // Tick limit
    if (this.state.tickActions >= this.config.maxActionsPerTick) {
      return {
        allowed: false,
        reason: `Tick limit reached (${this.config.maxActionsPerTick} actions per tick)`,
      };
    }

    // Minute limit
    if (this.state.minuteActions >= this.config.maxActionsPerMinute) {
      return {
        allowed: false,
        reason: `Minute limit reached (${this.config.maxActionsPerMinute} actions per minute)`,
      };
    }

    // Hour limit
    if (this.state.hourActions >= this.config.maxActionsPerHour) {
      return {
        allowed: false,
        reason: `Hour limit reached (${this.config.maxActionsPerHour} actions per hour)`,
      };
    }

    // Day limit
    if (this.state.dayOrders >= this.config.maxOrdersPerDay) {
      return {
        allowed: false,
        reason: `Day limit reached (${this.config.maxOrdersPerDay} orders per day)`,
      };
    }

    return { allowed: true };
  }

  /**
   * Record that an action was executed.
   */
  recordAction(now?: number): void {
    const ts = now ?? Date.now();
    this.maybeResetWindows(ts);
    this.state.tickActions++;
    this.state.minuteActions++;
    this.state.hourActions++;
    this.state.dayOrders++;
  }

  /**
   * Record an error, potentially tripping the circuit breaker.
   */
  recordError(now?: number): void {
    const ts = now ?? Date.now();
    this.state.consecutiveErrors++;

    const cb = this.config.circuitBreaker;
    if (cb.enabled && this.state.consecutiveErrors >= cb.maxConsecutiveErrors) {
      this.state.circuitOpen = true;
      this.state.circuitOpenedAt = ts;
    }
  }

  /**
   * Record a successful operation, resetting the consecutive error count.
   */
  recordSuccess(_now?: number): void {
    this.state.consecutiveErrors = 0;
  }

  /**
   * Check if the circuit breaker is currently open.
   * If the cooldown period has elapsed, the circuit is automatically closed.
   */
  isCircuitOpen(now?: number): boolean {
    const ts = now ?? Date.now();
    const cb = this.config.circuitBreaker;

    if (!cb.enabled || !this.state.circuitOpen) return false;

    // Check cooldown
    if (this.state.circuitOpenedAt !== undefined) {
      const elapsed = ts - this.state.circuitOpenedAt;
      if (elapsed >= cb.cooldownSeconds * 1000) {
        // Cooldown has elapsed — close the circuit
        this.state.circuitOpen = false;
        this.state.circuitOpenedAt = undefined;
        this.state.consecutiveErrors = 0;
        return false;
      }
    }

    return true;
  }

  /**
   * Reset all state.
   */
  reset(): void {
    const now = Date.now();
    this.state = {
      tickActions: 0,
      minuteActions: 0,
      hourActions: 0,
      dayOrders: 0,
      consecutiveErrors: 0,
      circuitOpen: false,
      circuitOpenedAt: undefined,
      lastResetMinute: this.minuteBucket(now),
      lastResetHour: this.hourBucket(now),
      lastResetDay: this.dayBucket(now),
    };
  }

  /**
   * Reset the tick action counter (called at the start of each new tick).
   */
  resetTick(): void {
    this.state.tickActions = 0;
  }

  /**
   * Get a snapshot of the current state.
   */
  getState(): RateLimitState {
    return { ...this.state };
  }

  /**
   * Get the current configuration.
   */
  getConfig(): RateLimitConfig {
    return {
      ...this.config,
      circuitBreaker: { ...this.config.circuitBreaker },
    };
  }

  // -----------------------------------------------------------------------
  // Internal
  // -----------------------------------------------------------------------

  private minuteBucket(ts: number): number {
    return Math.floor(ts / MS_PER_MINUTE);
  }

  private hourBucket(ts: number): number {
    return Math.floor(ts / MS_PER_HOUR);
  }

  private dayBucket(ts: number): number {
    return Math.floor(ts / MS_PER_DAY);
  }

  private maybeResetWindows(ts: number): void {
    const currentMinute = this.minuteBucket(ts);
    const currentHour = this.hourBucket(ts);
    const currentDay = this.dayBucket(ts);

    if (currentMinute !== this.state.lastResetMinute) {
      this.state.minuteActions = 0;
      this.state.lastResetMinute = currentMinute;
    }

    if (currentHour !== this.state.lastResetHour) {
      this.state.hourActions = 0;
      this.state.lastResetHour = currentHour;
    }

    if (currentDay !== this.state.lastResetDay) {
      this.state.dayOrders = 0;
      this.state.lastResetDay = currentDay;
    }
  }
}
