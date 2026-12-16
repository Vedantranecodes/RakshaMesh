import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.server-key');

export const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export function applySecurityHeaders(res, isHttps = false) {
  res.setHeader('Content-Security-Policy', STRICT_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), payment=()');
  res.setHeader('Cache-Control', 'no-store');
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

export function loadOrCreateMasterKey(dataDir = DATA_DIR) {
  const envKey = process.env.RAKSHAMESH_MASTER_KEY?.trim();
  if (envKey) {
    if (/^[0-9a-f]{64}$/i.test(envKey)) {
      return Buffer.from(envKey, 'hex');
    }
    if (envKey.length >= 16) {
      return crypto.createHash('sha256').update(envKey, 'utf8').digest();
    }
  }
  const keyPath = dataDir === DATA_DIR ? KEY_FILE : path.join(dataDir, '.server-key');
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(keyPath)) {
    const raw = fs.readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export function deriveSubkey(masterKey, purpose) {
  return Buffer.from(
    crypto.hkdfSync('sha256', masterKey, Buffer.alloc(32, 0), Buffer.from(`rakshamesh:${purpose}`, 'utf8'), 32),
  );
}

/**
 * Encrypts sensitive JSON (for example, originator enclave vault fields or
 * server-custodied org private keys) using AES-256-GCM with a random 96-bit IV.
 */
export function encryptAtRest(plainObject, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(plainObject), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptAtRest(ciphertextBundle, key) {
  const parts = String(ciphertextBundle).split('.');
  if (parts.length !== 3) throw new Error('Malformed encrypted payload');
  const [ivB64, tagB64, ctB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Generates an org ECDH P-256 keypair for per-recipient encrypted envelopes
 * plus an org ECDSA P-256 keypair for signing redacted incident capsules.
 */
export function generateOrgKeypairs() {
  const ecdh = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const ecdsa = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const ecdsaPublicJwk = crypto.createPublicKey(ecdsa.publicKey).export({ format: 'jwk' });
  return {
    ecdhPublicPem: ecdh.publicKey,
    ecdhPrivatePem: ecdh.privateKey,
    ecdsaPublicPem: ecdsa.publicKey,
    ecdsaPrivatePem: ecdsa.privateKey,
    ecdsaPublicJwk,
  };
}

export function signPayloadEcdsa(canonicalPayload, privatePem) {
  const signer = crypto.createSign('SHA256');
  signer.update(canonicalPayload, 'utf8');
  signer.end();
  return signer.sign({ key: privatePem, dsaEncoding: 'ieee-p1363' }).toString('base64');
}

export function verifyPayloadEcdsa(canonicalPayload, signatureB64, publicPemOrJwk) {
  try {
    const keyObj =
      typeof publicPemOrJwk === 'string'
        ? crypto.createPublicKey(publicPemOrJwk)
        : crypto.createPublicKey({ key: publicPemOrJwk, format: 'jwk' });
    const verifier = crypto.createVerify('SHA256');
    verifier.update(canonicalPayload, 'utf8');
    verifier.end();
    return verifier.verify(
      { key: keyObj, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signatureB64, 'base64'),
    );
  } catch {
    return false;
  }
}

/**
 * Seals a redacted capsule payload specifically for ONE recipient's ECDH P-256
 * public key using an ephemeral P-256 key + HKDF-SHA256 + AES-256-GCM.
 */
export function sealRecipientEnvelope(payloadObject, recipientEcdhPublicPem, recipientOrgId) {
  const ephemeral = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const recipientPub = crypto.createPublicKey(recipientEcdhPublicPem);
  const sharedSecret = crypto.diffieHellman({
    privateKey: ephemeral.privateKey,
    publicKey: recipientPub,
  });
  const aesKey = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      sharedSecret,
      Buffer.alloc(32, 0),
      Buffer.from(`rakshamesh:envelope:${recipientOrgId}`, 'utf8'),
      32,
    ),
  );
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(`recipient:${recipientOrgId}`, 'utf8');
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(payloadObject), 'utf8')),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    scheme: 'ECDH-P256 + HKDF-SHA256 + AES-256-GCM',
    recipientOrgId,
    ephemeralPublicPem: ephemeral.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

export function openRecipientEnvelope(envelope, recipientEcdhPrivatePem, recipientOrgId) {
  const ephPub = crypto.createPublicKey(envelope.ephemeralPublicPem);
  const recPriv = crypto.createPrivateKey(recipientEcdhPrivatePem);
  const sharedSecret = crypto.diffieHellman({
    privateKey: recPriv,
    publicKey: ephPub,
  });
  const aesKey = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      sharedSecret,
      Buffer.alloc(32, 0),
      Buffer.from(`rakshamesh:envelope:${recipientOrgId}`, 'utf8'),
      32,
    ),
  );
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, Buffer.from(envelope.iv, 'base64'));
  decipher.setAAD(Buffer.from(`recipient:${recipientOrgId}`, 'utf8'));
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(plain.toString('utf8'));
}

export function parseCookies(headerValue) {
  const out = {};
  if (!headerValue) return out;
  for (const part of String(headerValue).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

export function readJsonBody(req, maxBytes = 131072) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({});
          return;
        }
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Malformed JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function sanitizeText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}
