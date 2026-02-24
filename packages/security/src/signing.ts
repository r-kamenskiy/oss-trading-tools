import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto';

import { canonicalize } from '@oss-schema/canonical';
import type { SigningKeyPair, Signature, SignedDocument, VerifyResult } from './types.js';

const ALGORITHM = 'ed25519' as const;

/**
 * Compute SHA-256 hash of a string, returned as hex.
 */
function sha256(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isHexSha256(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value);
}

/**
 * Generate a key pair for signing.
 */
export function generateKeyPair(): SigningKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');

  const publicKeyDer = publicKey.export({ format: 'der', type: 'spki' });
  const privateKeyDer = privateKey.export({ format: 'der', type: 'pkcs8' });

  return {
    publicKey: publicKeyDer.toString('base64'),
    privateKey: privateKeyDer.toString('base64'),
    algorithm: ALGORITHM,
  };
}

/**
 * Sign a document, producing a SignedDocument with an attached Signature.
 *
 * Process:
 *   1. Canonicalize the document (sort keys, JSON, 2-space indent, LF)
 *   2. SHA-256 hash the canonical form
 *   3. Ed25519-sign the canonical hash with the private key
 *   4. Return the document + signature metadata
 */
export function signDocument(doc: Record<string, unknown>, privateKey: string): SignedDocument {
  const canonical = canonicalize(doc);
  const canonicalHash = sha256(canonical);

  const privateKeyObj = createPrivateKey({
    key: Buffer.from(privateKey, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKeyObj = createPublicKey(privateKeyObj);
  const publicKeyDer = publicKeyObj.export({ format: 'der', type: 'spki' });
  const publicKey = publicKeyDer.toString('base64');

  const sig = sign(null, Buffer.from(canonicalHash, 'hex'), privateKeyObj).toString('base64');
  const timestamp = new Date().toISOString();

  const signature: Signature = {
    algorithm: ALGORITHM,
    publicKey,
    signature: sig,
    timestamp,
    canonicalHash,
  };

  return { document: doc, signature };
}

/**
 * Verify a signed document against a public key.
 *
 * Process:
 *   1. Re-canonicalize the document
 *   2. Re-compute the SHA-256 hash
 *   3. Check that the canonical hash matches
 *   4. Verify the Ed25519 signature using the public key.
 */
export function verifySignature(signedDoc: SignedDocument, publicKey: string): VerifyResult {
  const { document, signature } = signedDoc;

  // Check algorithm
  if (signature.algorithm !== ALGORITHM) {
    return { valid: false, reason: `Unsupported algorithm: ${signature.algorithm}` };
  }

  if (!isNonEmptyString(signature.publicKey)) {
    return { valid: false, reason: 'Invalid signature format (missing public key)' };
  }
  if (!isNonEmptyString(signature.signature)) {
    return { valid: false, reason: 'Invalid signature format (missing signature bytes)' };
  }
  if (!isNonEmptyString(signature.canonicalHash) || !isHexSha256(signature.canonicalHash)) {
    return { valid: false, reason: 'Invalid signature format (invalid canonical hash)' };
  }
  if (!isNonEmptyString(signature.timestamp)) {
    return { valid: false, reason: 'Invalid signature format (missing timestamp)' };
  }
  if (!isNonEmptyString(publicKey)) {
    return { valid: false, reason: 'Invalid public key format' };
  }

  // Check public key matches (normalize base64-encoded DER bytes).
  const sigPublicKeyDer = Buffer.from(signature.publicKey, 'base64');
  const providedPublicKeyDer = Buffer.from(publicKey, 'base64');
  if (
    sigPublicKeyDer.length === 0 ||
    providedPublicKeyDer.length === 0 ||
    !sigPublicKeyDer.equals(providedPublicKeyDer)
  ) {
    return { valid: false, reason: 'Public key mismatch' };
  }

  let publicKeyObj;
  try {
    publicKeyObj = createPublicKey({
      key: providedPublicKeyDer,
      format: 'der',
      type: 'spki',
    });
  } catch {
    return { valid: false, reason: 'Invalid public key format' };
  }

  // Re-canonicalize and hash
  const canonical = canonicalize(document);
  const canonicalHash = sha256(canonical);

  // Check canonical hash matches
  if (canonicalHash !== signature.canonicalHash) {
    return {
      valid: false,
      reason: 'Document has been tampered with (canonical hash mismatch)',
    };
  }

  // Verify signature
  const sigBytes = Buffer.from(signature.signature, 'base64');
  if (sigBytes.length !== 64) {
    return { valid: false, reason: 'Invalid signature format (signature must be 64 bytes)' };
  }
  const ok = verify(null, Buffer.from(canonicalHash, 'hex'), publicKeyObj, sigBytes);
  if (!ok) {
    return { valid: false, reason: 'Signature verification failed' };
  }

  return {
    valid: true,
    signer: publicKey,
    timestamp: signature.timestamp,
  };
}

/**
 * Verify a signed document using the private key (full cryptographic verification).
 */
export function verifySignatureWithPrivateKey(
  signedDoc: SignedDocument,
  privateKey: string,
): VerifyResult {
  let privateKeyObj;
  try {
    privateKeyObj = createPrivateKey({
      key: Buffer.from(privateKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    });
  } catch {
    return { valid: false, reason: 'Invalid private key format' };
  }

  const publicKeyDer = createPublicKey(privateKeyObj).export({ format: 'der', type: 'spki' });
  const derivedPublicKey = publicKeyDer.toString('base64');

  const result = verifySignature(signedDoc, derivedPublicKey);
  if (result.valid) {
    return result;
  }

  // Provide a more specific message when the private key does not match the signature's public key.
  if (result.reason === 'Public key mismatch') {
    return { valid: false, reason: 'Public key mismatch (wrong private key)' };
  }

  return result;
}

/**
 * Export a signature to `.oss.sig` JSON format.
 */
export function exportSignature(sig: Signature): string {
  return JSON.stringify(
    {
      oss_signature: {
        version: '1.0',
        algorithm: sig.algorithm,
        public_key: sig.publicKey,
        signature: sig.signature,
        timestamp: sig.timestamp,
        canonical_hash: sig.canonicalHash,
      },
    },
    null,
    2,
  );
}

/**
 * Import a signature from `.oss.sig` JSON format.
 */
export function importSignature(sigJson: string): Signature {
  let parsed: unknown;
  try {
    parsed = JSON.parse(sigJson) as unknown;
  } catch {
    throw new Error('Invalid signature JSON');
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new Error('Invalid signature format: missing oss_signature field');
  }

  const ossSig = (parsed as { oss_signature?: unknown }).oss_signature;
  if (ossSig === null || typeof ossSig !== 'object') {
    throw new Error('Invalid signature format: missing oss_signature field');
  }

  const s = ossSig as {
    version?: unknown;
    algorithm?: unknown;
    public_key?: unknown;
    signature?: unknown;
    timestamp?: unknown;
    canonical_hash?: unknown;
  };

  if (
    !isNonEmptyString(s.version) ||
    !isNonEmptyString(s.algorithm) ||
    !isNonEmptyString(s.public_key) ||
    !isNonEmptyString(s.signature) ||
    !isNonEmptyString(s.timestamp) ||
    !isNonEmptyString(s.canonical_hash)
  ) {
    throw new Error('Invalid signature format: missing required fields');
  }
  if (s.algorithm !== ALGORITHM) {
    throw new Error(`Unsupported algorithm: ${s.algorithm}`);
  }
  if (!isHexSha256(s.canonical_hash)) {
    throw new Error('Invalid signature format: invalid canonical_hash');
  }

  const publicKeyDer = Buffer.from(s.public_key, 'base64');
  if (publicKeyDer.length === 0) {
    throw new Error('Invalid signature format: invalid public_key');
  }

  const sigBytes = Buffer.from(s.signature, 'base64');
  if (sigBytes.length !== 64) {
    throw new Error('Invalid signature format: invalid signature');
  }

  if (isNaN(new Date(s.timestamp).getTime())) {
    throw new Error('Invalid signature format: invalid timestamp');
  }

  return {
    algorithm: ALGORITHM,
    publicKey: s.public_key,
    signature: s.signature,
    timestamp: s.timestamp,
    canonicalHash: s.canonical_hash,
  };
}
