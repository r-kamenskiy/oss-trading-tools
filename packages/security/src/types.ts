// --- Signing ---

export interface SigningKeyPair {
  /** Public key (SPKI DER), base64-encoded. */
  publicKey: string;
  /** Private key (PKCS8 DER), base64-encoded. */
  privateKey: string;
  algorithm: 'ed25519';
}

export interface Signature {
  algorithm: 'ed25519';
  /** Public key (SPKI DER), base64-encoded. */
  publicKey: string;
  /** Ed25519 signature bytes, base64-encoded. */
  signature: string;
  timestamp: string; // ISO 8601
  canonicalHash: string; // SHA-256 of canonical form
}

export interface SignedDocument {
  document: Record<string, unknown>;
  signature: Signature;
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
  signer?: string;
  timestamp?: string;
}

// --- Audit ---

export interface AuditResult {
  score: number; // 0-100 (higher = safer)
  issues: AuditIssue[];
  summary: AuditSummary;
}

export interface AuditIssue {
  code: string; // A100-A399
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  message: string;
  path?: string;
  recommendation?: string;
}

export interface AuditSummary {
  hasStopLoss: boolean;
  hasTakeProfit: boolean;
  hasMaxDrawdown: boolean;
  hasTrailingStop: boolean;
  maxLeverage: number;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  expressionComplexity: number; // avg depth
  ruleCount: number;
  indicatorCount: number;
  estimatedMaxLoss: string; // description
}

// --- Rate Limiting ---

export interface RateLimitConfig {
  maxActionsPerTick: number;
  maxActionsPerMinute: number;
  maxActionsPerHour: number;
  maxOrdersPerDay: number;
  circuitBreaker: CircuitBreakerConfig;
}

export interface CircuitBreakerConfig {
  enabled: boolean;
  maxConsecutiveErrors: number;
  cooldownSeconds: number;
  maxLossBeforeHalt: number; // percentage
}

export interface RateLimitState {
  tickActions: number;
  minuteActions: number;
  hourActions: number;
  dayOrders: number;
  consecutiveErrors: number;
  circuitOpen: boolean;
  circuitOpenedAt?: number;
  lastResetMinute: number;
  lastResetHour: number;
  lastResetDay: number;
}

// --- Sandbox ---

export interface SandboxManifest {
  name: string;
  version: string;
  capabilities: SandboxCapability[];
  limits: SandboxLimits;
}

export interface SandboxCapability {
  type: 'network' | 'filesystem' | 'crypto' | 'timer' | 'logging';
  scope?: string;
}

export interface SandboxLimits {
  maxMemoryMb: number;
  maxCpuTimeMs: number;
  maxNetworkRequests: number;
  maxFileOperations: number;
}
