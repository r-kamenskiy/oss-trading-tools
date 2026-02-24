# @oss-schema/security

Security tools for the OSS ecosystem. Provides cryptographic signing and verification for strategy documents, security auditing, rate limiting, and sandbox manifest validation for safe strategy execution.

## Installation

```bash
npm install @oss-schema/security
```

## Usage

```ts
import {
  generateKeyPair,
  signDocument,
  verifySignature,
  auditStrategy,
  RateLimiter,
  validateManifest,
  createDefaultManifest,
} from '@oss-schema/security';

// Sign a strategy document
const keyPair = await generateKeyPair();
const signed = await signDocument(strategyDoc, keyPair.privateKey);

// Verify a signed document
const result = await verifySignature(signed, keyPair.publicKey);
console.log('Valid:', result.valid);

// Audit a strategy for security issues
const audit = auditStrategy(strategyDoc);
console.log('Issues:', audit.issues.length);
console.log('Summary:', audit.summary);

// Rate limiting for API or execution throttling
const limiter = new RateLimiter({ maxRequests: 100, windowMs: 60000 });
if (limiter.tryConsume()) {
  // proceed with request
}

// Sandbox manifest for safe execution
const manifest = createDefaultManifest();
manifest.capabilities = ['network:read', 'data:ohlcv'];
const valid = validateManifest(manifest);
```

## API Overview

### Signing and Verification

- **`generateKeyPair()`** -- Generate an Ed25519 key pair for document signing.
- **`signDocument(doc, privateKey)`** -- Sign an OSS document, producing a `SignedDocument` with an embedded signature.
- **`verifySignature(signed, publicKey)`** -- Verify a signed document's integrity and authenticity.
- **`exportSignature(signature)`** / **`importSignature(data)`** -- Serialize and deserialize signatures for storage or transmission.

### Audit

- **`auditStrategy(doc)`** -- Static security audit of a strategy document. Checks for unsafe expressions, excessive permissions, missing risk controls, and other OWASP-aligned concerns.

### Rate Limiting

- **`RateLimiter`** -- Sliding-window rate limiter for throttling API calls or execution frequency.
- **`DEFAULT_RATE_LIMIT_CONFIG`** -- Sensible default configuration.

### Sandbox

- **`createDefaultManifest()`** -- Create a default sandbox manifest with minimal permissions.
- **`validateManifest(manifest)`** -- Validate a sandbox manifest against the allowed capability set.
- **`checkCapability(manifest, capability)`** -- Check whether a manifest grants a specific capability.
- **`estimateResourceUsage(doc)`** -- Estimate CPU, memory, and network resource usage for a strategy.

### Types

`SigningKeyPair`, `Signature`, `SignedDocument`, `VerifyResult`, `AuditResult`, `AuditIssue`, `AuditSummary`, `RateLimitConfig`, `CircuitBreakerConfig`, `RateLimitState`, `SandboxManifest`, `SandboxCapability`, `SandboxLimits`

## Documentation

See the [OSS Specification](https://oss-spec.org) for security requirements and trust model.

## License

Apache-2.0
