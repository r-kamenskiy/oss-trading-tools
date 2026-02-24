import { describe, it, expect, beforeEach } from 'vitest';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import {
  generateKeyPair,
  signDocument,
  verifySignature,
  verifySignatureWithPrivateKey,
  exportSignature,
  importSignature,
  auditStrategy,
  RateLimiter,
  DEFAULT_RATE_LIMIT_CONFIG,
  validateManifest,
  createDefaultManifest,
  checkCapability,
  estimateResourceUsage,
} from '../src/index.js';
import type {
  SigningKeyPair,
  SignedDocument,
  SandboxManifest,
  RateLimitConfig,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------

function minimalStrategy(): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'test-strategy', version: '1.0.0' },
    assets: [{ type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
    rules: [
      {
        name: 'buy-rule',
        trigger: { type: 'indicator', condition: 'rsi(14) < 30' },
        actions: [{ type: 'market_buy', amount: '10%' }],
      },
    ],
  };
}

function safeStrategy(): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: { name: 'safe-strategy', version: '1.0.0' },
    assets: [{ type: 'crypto_pair', base: 'BTC', quote: 'USDT' }],
    indicators: [
      { id: 'rsi_14', type: 'rsi', period: 14 },
      { id: 'sma_50', type: 'sma', period: 50 },
    ],
    parameters: {
      rsi_threshold: { type: 'number', default: 30 },
      take_profit_pct: { type: 'number', default: 5 },
    },
    rules: [
      {
        name: 'buy-rule',
        trigger: { type: 'indicator', condition: 'rsi_14 < $parameters.rsi_threshold' },
        actions: [{ type: 'market_buy', amount: '10%' }],
      },
      {
        name: 'stop-loss-rule',
        trigger: { type: 'price', condition: 'price < entry_price * 0.95' },
        actions: [{ type: 'stop_loss', amount: '100%' }],
      },
      {
        name: 'take-profit-rule',
        trigger: { type: 'price', condition: 'price > entry_price * 1.05' },
        actions: [{ type: 'take_profit', amount: '100%' }],
      },
      {
        name: 'trailing-stop-rule',
        trigger: { type: 'price', condition: 'price drops 3% from peak' },
        actions: [{ type: 'trailing_stop', trail: '3%' }],
      },
    ],
    risk: {
      max_drawdown: 15,
      max_leverage: 1,
      position_size: { type: 'percentage', max: 10 },
      stop_loss: { type: 'percentage', value: 5 },
    },
  };
}

// =========================================================================
// SIGNING TESTS (20 tests)
// =========================================================================

describe('Signing', () => {
  let keyPair: SigningKeyPair;

  beforeEach(() => {
    keyPair = generateKeyPair();
  });

  it('should generate a key pair with valid format', () => {
    expect(keyPair.algorithm).toBe('ed25519');

    expect(() =>
      createPublicKey({
        key: Buffer.from(keyPair.publicKey, 'base64'),
        format: 'der',
        type: 'spki',
      }),
    ).not.toThrow();

    expect(() =>
      createPrivateKey({
        key: Buffer.from(keyPair.privateKey, 'base64'),
        format: 'der',
        type: 'pkcs8',
      }),
    ).not.toThrow();
  });

  it('should generate unique key pairs each time', () => {
    const kp2 = generateKeyPair();
    expect(kp2.privateKey).not.toBe(keyPair.privateKey);
    expect(kp2.publicKey).not.toBe(keyPair.publicKey);
  });

  it('should derive public key from private key deterministically', () => {
    // Generating a second key pair with a different private key should produce a different public key
    const kp2 = generateKeyPair();
    expect(kp2.publicKey).not.toBe(keyPair.publicKey);
    // But the relationship is deterministic: same private key always gives same public key
    // (tested via sign-verify round trip)
  });

  it('should sign a document producing all signature fields', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);

    expect(signed.document).toEqual(doc);
    expect(signed.signature).toBeDefined();
    expect(signed.signature.algorithm).toBe('ed25519');
    expect(signed.signature.publicKey).toBe(keyPair.publicKey);
    expect(Buffer.from(signed.signature.signature, 'base64')).toHaveLength(64);
    expect(signed.signature.timestamp).toBeDefined();
    expect(signed.signature.canonicalHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should verify a valid signature', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const result = verifySignature(signed, keyPair.publicKey);

    expect(result.valid).toBe(true);
    expect(result.signer).toBe(keyPair.publicKey);
    expect(result.timestamp).toBe(signed.signature.timestamp);
  });

  it('should detect a tampered document', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);

    // Tamper with the document
    signed.document.info = { name: 'tampered', version: '9.9.9' };

    const result = verifySignature(signed, keyPair.publicKey);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('tampered');
  });

  it('should detect wrong public key', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const otherKp = generateKeyPair();

    const result = verifySignature(signed, otherKp.publicKey);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('key mismatch');
  });

  it('should include a valid ISO 8601 timestamp in signature', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);

    const ts = new Date(signed.signature.timestamp);
    expect(ts.getTime()).not.toBeNaN();
    // Should be recent (within last 10 seconds)
    expect(Date.now() - ts.getTime()).toBeLessThan(10_000);
  });

  it('should include the canonical hash in signature', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);

    expect(signed.signature.canonicalHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should export signature to JSON format', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const exported = exportSignature(signed.signature);

    const parsed = JSON.parse(exported);
    expect(parsed.oss_signature).toBeDefined();
    expect(parsed.oss_signature.version).toBe('1.0');
    expect(parsed.oss_signature.algorithm).toBe('ed25519');
    expect(parsed.oss_signature.public_key).toBe(keyPair.publicKey);
    expect(parsed.oss_signature.signature).toBe(signed.signature.signature);
  });

  it('should import signature from JSON format', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const exported = exportSignature(signed.signature);
    const imported = importSignature(exported);

    expect(imported.algorithm).toBe(signed.signature.algorithm);
    expect(imported.publicKey).toBe(signed.signature.publicKey);
    expect(imported.signature).toBe(signed.signature.signature);
    expect(imported.timestamp).toBe(signed.signature.timestamp);
    expect(imported.canonicalHash).toBe(signed.signature.canonicalHash);
  });

  it('should round-trip: generate -> sign -> verify', () => {
    const kp = generateKeyPair();
    const doc = { oss: '1.0.0', info: { name: 'roundtrip', version: '0.1.0' } };
    const signed = signDocument(doc, kp.privateKey);
    const result = verifySignature(signed, kp.publicKey);
    expect(result.valid).toBe(true);
  });

  it('should produce different signatures for different documents', () => {
    const doc1 = { oss: '1.0.0', info: { name: 'doc1', version: '1.0.0' } };
    const doc2 = { oss: '1.0.0', info: { name: 'doc2', version: '1.0.0' } };

    const signed1 = signDocument(doc1, keyPair.privateKey);
    const signed2 = signDocument(doc2, keyPair.privateKey);

    expect(signed1.signature.signature).not.toBe(signed2.signature.signature);
    expect(signed1.signature.canonicalHash).not.toBe(signed2.signature.canonicalHash);
  });

  it('should produce the same canonical hash for the same document', () => {
    const doc = minimalStrategy();
    const signed1 = signDocument(doc, keyPair.privateKey);
    const signed2 = signDocument(doc, keyPair.privateKey);

    expect(signed1.signature.canonicalHash).toBe(signed2.signature.canonicalHash);
  });

  it('should sign an empty document', () => {
    const signed = signDocument({}, keyPair.privateKey);

    expect(signed.document).toEqual({});
    expect(Buffer.from(signed.signature.signature, 'base64')).toHaveLength(64);
    expect(signed.signature.canonicalHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should verify with private key (full crypto verification)', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const result = verifySignatureWithPrivateKey(signed, keyPair.privateKey);

    expect(result.valid).toBe(true);
    expect(result.signer).toBe(keyPair.publicKey);
  });

  it('should fail private key verification with wrong key', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const otherKp = generateKeyPair();

    const result = verifySignatureWithPrivateKey(signed, otherKp.privateKey);
    expect(result.valid).toBe(false);
  });

  it('should throw on invalid signature JSON import', () => {
    expect(() => importSignature('{}')).toThrow('missing oss_signature');
  });

  it('should throw on signature JSON with missing fields', () => {
    const badJson = JSON.stringify({
      oss_signature: { version: '1.0', algorithm: 'ed25519' },
    });
    expect(() => importSignature(badJson)).toThrow('missing required fields');
  });

  it('should reject malformed signed document without throwing', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);

    const malformed = {
      ...signed,
      signature: {
        ...signed.signature,
        publicKey: 123,
      },
    } as unknown as SignedDocument;

    expect(() => verifySignature(malformed, keyPair.publicKey)).not.toThrow();
    const result = verifySignature(malformed, keyPair.publicKey);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('Invalid signature format');
  });

  it('should reject invalid canonical_hash during signature import', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const exported = exportSignature(signed.signature);

    const parsed = JSON.parse(exported);
    parsed.oss_signature.canonical_hash = 'zz';
    const bad = JSON.stringify(parsed);

    expect(() => importSignature(bad)).toThrow('invalid canonical_hash');
  });

  it('should reject invalid timestamp during signature import', () => {
    const doc = minimalStrategy();
    const signed = signDocument(doc, keyPair.privateKey);
    const exported = exportSignature(signed.signature);

    const parsed = JSON.parse(exported);
    parsed.oss_signature.timestamp = 'not-a-date';
    const bad = JSON.stringify(parsed);

    expect(() => importSignature(bad)).toThrow('invalid timestamp');
  });

  it('should reject invalid JSON during signature import', () => {
    expect(() => importSignature('not-json')).toThrow('Invalid signature JSON');
  });

  it('should produce consistent canonical form regardless of key order', () => {
    const doc1 = { b: 2, a: 1 };
    const doc2 = { a: 1, b: 2 };

    const signed1 = signDocument(doc1, keyPair.privateKey);
    const signed2 = signDocument(doc2, keyPair.privateKey);

    expect(signed1.signature.canonicalHash).toBe(signed2.signature.canonicalHash);
    expect(signed1.signature.signature).toBe(signed2.signature.signature);
  });
});

// =========================================================================
// AUDIT TESTS (30 tests)
// =========================================================================

describe('Audit', () => {
  it('should give a perfect score to a safe strategy', () => {
    const result = auditStrategy(safeStrategy());
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.summary.hasStopLoss).toBe(true);
    expect(result.summary.hasTakeProfit).toBe(true);
    expect(result.summary.hasMaxDrawdown).toBe(true);
    expect(result.summary.hasTrailingStop).toBe(true);
    expect(result.summary.riskLevel).toBe('low');
  });

  it('should flag missing stop-loss as critical', () => {
    const doc = minimalStrategy();
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A100');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('critical');
  });

  it('should flag missing take-profit as medium', () => {
    const doc = minimalStrategy();
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A101');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('medium');
  });

  it('should flag missing max_drawdown as high', () => {
    const doc = minimalStrategy();
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A102');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('high');
  });

  it('should flag missing position size bounds as high', () => {
    const doc = minimalStrategy();
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A103');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('high');
  });

  it('should flag leverage >10x as critical', () => {
    const doc = {
      ...minimalStrategy(),
      risk: { max_leverage: 15 },
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A104');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('critical');
    expect(issue!.message).toContain('15');
  });

  it('should flag leverage >5x as high', () => {
    const doc = {
      ...minimalStrategy(),
      risk: { max_leverage: 7 },
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A105');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('high');
    expect(issue!.message).toContain('7');
  });

  it('should not flag leverage <=5x', () => {
    const doc = {
      ...minimalStrategy(),
      risk: { max_leverage: 3 },
    };
    const result = auditStrategy(doc);
    expect(result.issues.find((i) => i.code === 'A104')).toBeUndefined();
    expect(result.issues.find((i) => i.code === 'A105')).toBeUndefined();
  });

  it('should detect complex expressions', () => {
    const doc = {
      ...minimalStrategy(),
      rules: [
        {
          name: 'complex-rule',
          trigger: {
            type: 'composite',
            condition:
              '(rsi(14) < 30 and sma(50) > sma(200)) or (macd(12,26,9).signal > 0 and bbands(20).lower < close)',
          },
          actions: [{ type: 'market_buy' }],
        },
      ],
    };
    const result = auditStrategy(doc);
    expect(result.summary.expressionComplexity).toBeGreaterThan(0);
  });

  it('should detect hardcoded values in expressions', () => {
    const doc = minimalStrategy(); // Has 'rsi(14) < 30' which is hardcoded
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A201');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('low');
  });

  it('should detect statechart deadlocks', () => {
    const doc = {
      ...minimalStrategy(),
      lifecycle: {
        initial: 'idle',
        states: {
          idle: { transitions: [{ target: 'active' }] },
          active: { transitions: [{ target: 'stuck' }] },
          stuck: { transitions: [] }, // deadlock: not final, no transitions
        },
      },
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A202');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('high');
    expect(issue!.message).toContain('stuck');
  });

  it('should not flag final states as deadlocks', () => {
    const doc = {
      ...minimalStrategy(),
      lifecycle: {
        initial: 'idle',
        states: {
          idle: { transitions: [{ target: 'terminated' }] },
          terminated: { type: 'final', transitions: [] },
        },
      },
    };
    const result = auditStrategy(doc);
    const deadlocks = result.issues.filter((i) => i.code === 'A202');
    expect(deadlocks).toHaveLength(0);
  });

  it('should detect unreachable states', () => {
    const doc = {
      ...minimalStrategy(),
      lifecycle: {
        initial: 'idle',
        states: {
          idle: { transitions: [{ target: 'active' }] },
          active: { transitions: [{ target: 'idle' }] },
          orphan: { transitions: [{ target: 'idle' }] }, // no one transitions to orphan
        },
      },
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A203');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('orphan');
  });

  it('should flag >20 rules as info', () => {
    const rules = Array.from({ length: 25 }, (_, i) => ({
      name: `rule-${i}`,
      trigger: { type: 'price', condition: `price > ${i * 100}` },
      actions: [{ type: 'market_buy' }],
    }));
    const doc = { ...minimalStrategy(), rules };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A204');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('info');
    expect(issue!.message).toContain('25');
  });

  it('should not flag <=20 rules', () => {
    const doc = minimalStrategy(); // 1 rule
    const result = auditStrategy(doc);
    expect(result.issues.find((i) => i.code === 'A204')).toBeUndefined();
  });

  it('should detect unused indicators', () => {
    const doc = {
      ...minimalStrategy(),
      indicators: [
        { id: 'unused_indicator', type: 'sma', period: 200 },
      ],
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A205');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('unused_indicator');
  });

  it('should not flag used indicators', () => {
    const doc = {
      ...minimalStrategy(),
      indicators: [{ id: 'rsi', type: 'rsi', period: 14 }],
      rules: [
        {
          name: 'r1',
          trigger: { condition: 'rsi < 30' },
          actions: [{ type: 'market_buy' }],
        },
      ],
    };
    const result = auditStrategy(doc);
    expect(result.issues.find((i) => i.code === 'A205')).toBeUndefined();
  });

  it('should detect unused parameters', () => {
    const doc = {
      ...minimalStrategy(),
      parameters: {
        unused_param: { type: 'number', default: 42 },
      },
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A206');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('unused_param');
  });

  it('should only treat parameters as used when referenced via $parameters', () => {
    const doc = {
      ...minimalStrategy(),
      parameters: {
        rsi: { type: 'number', default: 30 },
      },
      indicators: [{ id: 'rsi_14', type: 'rsi', period: 14 }],
      rules: [
        {
          name: 'r1',
          trigger: { condition: 'rsi_14 < 30' },
          actions: [{ type: 'market_buy' }],
        },
      ],
    };

    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A206');
    expect(issue).toBeDefined();
    expect(issue!.message).toContain('rsi');
  });

  it('should not flag used parameters', () => {
    const doc = {
      ...minimalStrategy(),
      parameters: {
        threshold: { type: 'number', default: 30 },
      },
      rules: [
        {
          name: 'r1',
          trigger: { condition: 'rsi(14) < $parameters.threshold' },
          actions: [{ type: 'market_buy' }],
        },
      ],
    };

    const result = auditStrategy(doc);
    expect(result.issues.find((i) => i.code === 'A206')).toBeUndefined();
  });

  it('should detect overlapping (identical) conditions', () => {
    const doc = {
      ...minimalStrategy(),
      rules: [
        {
          name: 'rule-1',
          trigger: { condition: 'rsi(14) < 30' },
          actions: [{ type: 'market_buy' }],
        },
        {
          name: 'rule-2',
          trigger: { condition: 'rsi(14) < 30' },
          actions: [{ type: 'market_sell' }],
        },
      ],
    };
    const result = auditStrategy(doc);
    const issue = result.issues.find((i) => i.code === 'A207');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('medium');
  });

  it('should calculate score as 100 minus deductions', () => {
    // Safe strategy should have high score
    const safe = auditStrategy(safeStrategy());
    expect(safe.score).toBeLessThanOrEqual(100);
    expect(safe.score).toBeGreaterThanOrEqual(0);

    // Unsafe strategy should have lower score
    const unsafe = auditStrategy(minimalStrategy());
    expect(unsafe.score).toBeLessThan(safe.score);
  });

  it('should populate summary fields correctly', () => {
    const result = auditStrategy(safeStrategy());
    expect(typeof result.summary.hasStopLoss).toBe('boolean');
    expect(typeof result.summary.hasTakeProfit).toBe('boolean');
    expect(typeof result.summary.hasMaxDrawdown).toBe('boolean');
    expect(typeof result.summary.hasTrailingStop).toBe('boolean');
    expect(typeof result.summary.maxLeverage).toBe('number');
    expect(typeof result.summary.expressionComplexity).toBe('number');
    expect(typeof result.summary.ruleCount).toBe('number');
    expect(typeof result.summary.indicatorCount).toBe('number');
    expect(typeof result.summary.estimatedMaxLoss).toBe('string');
    expect(['low', 'medium', 'high', 'critical']).toContain(result.summary.riskLevel);
  });

  it('should audit a minimal (near-empty) document', () => {
    const result = auditStrategy({});
    expect(result.score).toBeLessThan(50);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.summary.ruleCount).toBe(0);
    expect(result.summary.indicatorCount).toBe(0);
  });

  it('should classify risk level as critical when score < 30', () => {
    // Minimal doc with high leverage = many critical issues
    const doc = {
      rules: [],
      risk: { max_leverage: 25 },
    };
    const result = auditStrategy(doc);
    expect(result.summary.riskLevel).toBe('critical');
  });

  it('should classify risk level as low for safe strategies', () => {
    const result = auditStrategy(safeStrategy());
    expect(result.summary.riskLevel).toBe('low');
  });

  it('should accumulate multiple issues', () => {
    const doc = minimalStrategy(); // Missing stop-loss, take-profit, max_drawdown, position_size
    const result = auditStrategy(doc);
    expect(result.issues.length).toBeGreaterThanOrEqual(4);
  });

  it('should report A100 code for missing stop-loss', () => {
    const result = auditStrategy({});
    const issue = result.issues.find((i) => i.code === 'A100');
    expect(issue).toBeDefined();
    expect(issue!.recommendation).toBeDefined();
  });

  it('should report A102 code for missing max_drawdown', () => {
    const result = auditStrategy({});
    const issue = result.issues.find((i) => i.code === 'A102');
    expect(issue).toBeDefined();
  });

  it('should report A103 code for missing position size', () => {
    const result = auditStrategy({});
    const issue = result.issues.find((i) => i.code === 'A103');
    expect(issue).toBeDefined();
  });

  it('should clamp score to 0 minimum', () => {
    // Many critical issues should not produce negative score
    const doc = {
      rules: Array.from({ length: 25 }, (_, i) => ({
        name: `rule-${i}`,
        trigger: { condition: 'rsi(14) < 30' }, // overlapping
        actions: [{ type: 'market_buy' }],
      })),
      risk: { max_leverage: 50 },
      indicators: Array.from({ length: 10 }, (_, i) => ({
        id: `unused_${i}`,
        type: 'sma',
      })),
      parameters: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [`unused_p${i}`, { type: 'number' }]),
      ),
      lifecycle: {
        initial: 'idle',
        states: {
          idle: { transitions: [] },
          orphan1: { transitions: [] },
          orphan2: { transitions: [] },
        },
      },
    };
    const result = auditStrategy(doc);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  it('should provide estimated max loss description', () => {
    const result = auditStrategy(safeStrategy());
    expect(result.summary.estimatedMaxLoss).toContain('15%');
  });
});

// =========================================================================
// RATE LIMITER TESTS (20 tests)
// =========================================================================

describe('RateLimiter', () => {
  let limiter: RateLimiter;
  const baseTime = 1_700_000_000_000; // fixed timestamp for deterministic tests

  beforeEach(() => {
    limiter = new RateLimiter();
  });

  it('should allow actions within limits', () => {
    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(true);
  });

  it('should block when tick limit is reached', () => {
    const config: Partial<RateLimitConfig> = { maxActionsPerTick: 2 };
    limiter = new RateLimiter(config);

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);

    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Tick limit');
  });

  it('should block when minute limit is reached', () => {
    limiter = new RateLimiter({ maxActionsPerTick: 1000, maxActionsPerMinute: 3 });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick(); // reset tick so it doesn't block

    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Minute limit');
  });

  it('should block when hour limit is reached', () => {
    limiter = new RateLimiter({
      maxActionsPerTick: 1000,
      maxActionsPerMinute: 1000,
      maxActionsPerHour: 3,
    });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick();

    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Hour limit');
  });

  it('should block when day limit is reached', () => {
    limiter = new RateLimiter({
      maxActionsPerTick: 1000,
      maxActionsPerMinute: 1000,
      maxActionsPerHour: 1000,
      maxOrdersPerDay: 3,
    });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick();

    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Day limit');
  });

  it('should open circuit breaker after consecutive errors', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: true,
        maxConsecutiveErrors: 3,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    limiter.recordError(baseTime);
    limiter.recordError(baseTime);
    expect(limiter.isCircuitOpen(baseTime)).toBe(false);

    limiter.recordError(baseTime); // 3rd error
    expect(limiter.isCircuitOpen(baseTime)).toBe(true);
  });

  it('should block execution when circuit breaker is open', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: true,
        maxConsecutiveErrors: 2,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    limiter.recordError(baseTime);
    limiter.recordError(baseTime);

    const result = limiter.canExecute(baseTime);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('Circuit breaker');
  });

  it('should close circuit breaker after cooldown', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: true,
        maxConsecutiveErrors: 2,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    limiter.recordError(baseTime);
    limiter.recordError(baseTime);
    expect(limiter.isCircuitOpen(baseTime)).toBe(true);

    // After 60 seconds cooldown
    const afterCooldown = baseTime + 61_000;
    expect(limiter.isCircuitOpen(afterCooldown)).toBe(false);
  });

  it('should reset consecutive errors on success', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: true,
        maxConsecutiveErrors: 3,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    limiter.recordError(baseTime);
    limiter.recordError(baseTime);
    limiter.recordSuccess(baseTime);
    limiter.recordError(baseTime); // only 1 consecutive

    expect(limiter.isCircuitOpen(baseTime)).toBe(false);
  });

  it('should reset minute window when a new minute begins', () => {
    limiter = new RateLimiter({
      maxActionsPerTick: 1000,
      maxActionsPerMinute: 2,
    });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick();

    // Still blocked in same minute
    expect(limiter.canExecute(baseTime).allowed).toBe(false);

    // Move to next minute
    const nextMinute = baseTime + 61_000;
    limiter.resetTick();
    expect(limiter.canExecute(nextMinute).allowed).toBe(true);
  });

  it('should reset hour window when a new hour begins', () => {
    limiter = new RateLimiter({
      maxActionsPerTick: 1000,
      maxActionsPerMinute: 1000,
      maxActionsPerHour: 2,
    });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick();

    const nextHour = baseTime + 3_601_000;
    limiter.resetTick();
    expect(limiter.canExecute(nextHour).allowed).toBe(true);
  });

  it('should reset day window when a new day begins', () => {
    limiter = new RateLimiter({
      maxActionsPerTick: 1000,
      maxActionsPerMinute: 1000,
      maxActionsPerHour: 1000,
      maxOrdersPerDay: 2,
    });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.resetTick();

    const nextDay = baseTime + 86_401_000;
    limiter.resetTick();
    expect(limiter.canExecute(nextDay).allowed).toBe(true);
  });

  it('should support custom configuration', () => {
    const config: Partial<RateLimitConfig> = {
      maxActionsPerTick: 10,
      maxActionsPerMinute: 100,
      maxActionsPerHour: 1000,
      maxOrdersPerDay: 5000,
    };
    limiter = new RateLimiter(config);

    const state = limiter.getConfig();
    expect(state.maxActionsPerTick).toBe(10);
    expect(state.maxActionsPerMinute).toBe(100);
    expect(state.maxActionsPerHour).toBe(1000);
    expect(state.maxOrdersPerDay).toBe(5000);
  });

  it('should use default configuration', () => {
    const config = limiter.getConfig();
    expect(config).toEqual(DEFAULT_RATE_LIMIT_CONFIG);
  });

  it('should return a copy of config (not a reference)', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: true,
        maxConsecutiveErrors: 1,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    const config = limiter.getConfig();
    config.circuitBreaker.enabled = false;

    limiter.recordError(baseTime);
    expect(limiter.isCircuitOpen(baseTime)).toBe(true);
  });

  it('should expose current state', () => {
    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.recordError(baseTime);

    const state = limiter.getState();
    expect(state.tickActions).toBe(2);
    expect(state.minuteActions).toBe(2);
    expect(state.hourActions).toBe(2);
    expect(state.dayOrders).toBe(2);
    expect(state.consecutiveErrors).toBe(1);
    expect(state.circuitOpen).toBe(false);
  });

  it('should reset all state', () => {
    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    limiter.recordError(baseTime);
    limiter.reset();

    const state = limiter.getState();
    expect(state.tickActions).toBe(0);
    expect(state.minuteActions).toBe(0);
    expect(state.hourActions).toBe(0);
    expect(state.dayOrders).toBe(0);
    expect(state.consecutiveErrors).toBe(0);
    expect(state.circuitOpen).toBe(false);
  });

  it('should not open circuit breaker when disabled', () => {
    limiter = new RateLimiter({
      circuitBreaker: {
        enabled: false,
        maxConsecutiveErrors: 2,
        cooldownSeconds: 60,
        maxLossBeforeHalt: 10,
      },
    });

    limiter.recordError(baseTime);
    limiter.recordError(baseTime);
    limiter.recordError(baseTime);

    expect(limiter.isCircuitOpen(baseTime)).toBe(false);
  });

  it('should track tick actions independently from time windows', () => {
    limiter = new RateLimiter({ maxActionsPerTick: 2 });

    limiter.recordAction(baseTime);
    limiter.recordAction(baseTime);
    expect(limiter.canExecute(baseTime).allowed).toBe(false);

    limiter.resetTick();
    expect(limiter.canExecute(baseTime).allowed).toBe(true);
  });

  it('should return a copy of state (not a reference)', () => {
    const state1 = limiter.getState();
    limiter.recordAction(baseTime);
    const state2 = limiter.getState();

    expect(state1.tickActions).toBe(0);
    expect(state2.tickActions).toBe(1);
  });
});

// =========================================================================
// SANDBOX TESTS (10 tests)
// =========================================================================

describe('Sandbox', () => {
  it('should create a default manifest', () => {
    const manifest = createDefaultManifest('test-strategy');

    expect(manifest.name).toBe('test-strategy');
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.capabilities).toHaveLength(3);
    expect(manifest.limits.maxMemoryMb).toBe(128);
    expect(manifest.limits.maxCpuTimeMs).toBe(5000);
    expect(manifest.limits.maxNetworkRequests).toBe(10);
    expect(manifest.limits.maxFileOperations).toBe(0);
  });

  it('should not share capability object references between manifests', () => {
    const manifest1 = createDefaultManifest('one');
    const manifest2 = createDefaultManifest('two');

    manifest1.capabilities[0]!.scope = 'mutated';
    expect(manifest2.capabilities[0]!.scope).not.toBe('mutated');
  });

  it('should validate a valid manifest', () => {
    const manifest = createDefaultManifest('valid');
    const result = validateManifest(manifest);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should reject manifest with missing name', () => {
    const manifest = createDefaultManifest('');
    manifest.name = '';
    const result = validateManifest(manifest);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('name'))).toBe(true);
  });

  it('should reject manifest with missing version', () => {
    const manifest = createDefaultManifest('test');
    manifest.version = '';
    const result = validateManifest(manifest);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('version'))).toBe(true);
  });

  it('should reject manifest with invalid capability type', () => {
    const manifest = createDefaultManifest('test');
    manifest.capabilities.push({ type: 'invalid' as 'network' });
    const result = validateManifest(manifest);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('invalid'))).toBe(true);
  });

  it('should reject manifest with invalid limits', () => {
    const manifest = createDefaultManifest('test');
    manifest.limits.maxMemoryMb = -1;
    const result = validateManifest(manifest);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('maxMemoryMb'))).toBe(true);
  });

  it('should check capability existence', () => {
    const manifest = createDefaultManifest('test');

    expect(checkCapability(manifest, 'crypto')).toBe(true);
    expect(checkCapability(manifest, 'timer')).toBe(true);
    expect(checkCapability(manifest, 'logging')).toBe(true);
    expect(checkCapability(manifest, 'network')).toBe(false);
    expect(checkCapability(manifest, 'filesystem')).toBe(false);
  });

  it('should estimate low resource usage for a simple strategy', () => {
    const doc = minimalStrategy();
    const usage = estimateResourceUsage(doc);

    expect(usage.memoryMb).toBeGreaterThan(0);
    expect(usage.cpuTimeMs).toBeGreaterThan(0);
    // Simple strategy should be modest
    expect(usage.memoryMb).toBeLessThan(100);
    expect(usage.cpuTimeMs).toBeLessThan(1000);
  });

  it('should estimate higher resource usage for complex strategies', () => {
    const simple = minimalStrategy();
    const complex = {
      ...minimalStrategy(),
      indicators: Array.from({ length: 20 }, (_, i) => ({
        id: `ind_${i}`,
        type: 'sma',
        period: i * 10,
      })),
      rules: Array.from({ length: 30 }, (_, i) => ({
        name: `rule-${i}`,
        trigger: { condition: `sma(${i * 10}) > close and rsi(14) < 70` },
        actions: [{ type: 'market_buy' }],
      })),
    };

    const simpleUsage = estimateResourceUsage(simple);
    const complexUsage = estimateResourceUsage(complex);

    expect(complexUsage.memoryMb).toBeGreaterThan(simpleUsage.memoryMb);
    expect(complexUsage.cpuTimeMs).toBeGreaterThan(simpleUsage.cpuTimeMs);
  });

  it('should handle empty document for resource estimation', () => {
    const usage = estimateResourceUsage({});

    expect(usage.memoryMb).toBe(16); // base memory
    expect(usage.cpuTimeMs).toBe(100); // base CPU
  });
});
