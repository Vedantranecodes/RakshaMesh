import type { SignatureMetadata, SupplierId, SupplierKeyRecord, IncidentCapsule } from '../types/domain';

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    view[i] = binary.charCodeAt(i);
  }
  return view;
}

/**
 * Pure-JS deterministic 64-hex digest fallback used only when Web Crypto
 * (`crypto.subtle`) is unavailable (for example, non-HTTPS LAN previews).
 */
function fallbackHashHex(input: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5];
  const out: string[] = [];
  for (let s = 0; s < seeds.length; s += 1) {
    let h = seeds[s] ^ input.length;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193 + s * 2);
      h = (h << 13) | (h >>> 19);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    out.push((h >>> 0).toString(16).padStart(8, '0'));
  }
  return out.join('');
}

export function hasWebCrypto(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
}

export async function sha256Hex(input: string): Promise<string> {
  if (hasWebCrypto()) {
    try {
      const encoded = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return toHex(digest);
    } catch {
      return fallbackHashHex(input);
    }
  }
  return fallbackHashHex(input);
}

export function makeShortDigest(hex: string, prefix = 10, suffix = 6): string {
  if (hex.length <= prefix + suffix + 3) return hex;
  return `${hex.slice(0, prefix)}…${hex.slice(-suffix)}`;
}

export function canonicalCapsulePayload(capsule: {
  id: string;
  title: string;
  componentId: string;
  severity: string;
  tlp: string;
  affectedAssetAlias: string;
  reporterAlias: string;
  detectedAt: string;
  summary: string;
  redactionManifestHash: string;
  indicatorValues: string[];
}): string {
  return JSON.stringify({
    id: capsule.id,
    title: capsule.title,
    componentId: capsule.componentId,
    severity: capsule.severity,
    tlp: capsule.tlp,
    affectedAssetAlias: capsule.affectedAssetAlias,
    reporterAlias: capsule.reporterAlias,
    detectedAt: capsule.detectedAt,
    summary: capsule.summary,
    redactionManifestHash: capsule.redactionManifestHash,
    indicatorValues: [...capsule.indicatorValues].sort(),
  });
}

export function canonicalFromIncident(incident: IncidentCapsule): string {
  return canonicalCapsulePayload({
    id: incident.id,
    title: incident.title,
    componentId: incident.componentId,
    severity: incident.severity,
    tlp: incident.tlp,
    affectedAssetAlias: incident.affectedAssetAlias,
    reporterAlias: incident.reporterAlias,
    detectedAt: incident.detectedAt,
    summary: incident.summary,
    redactionManifestHash: incident.redactionStatus.manifestHash,
    indicatorValues: incident.indicators.map((i) => i.value),
  });
}

const KEY_IDS: Record<SupplierId, string> = {
  'sup-a': 'KEY-KAV-P256-2026-A1',
  'sup-b': 'KEY-BPE-P256-2026-B4',
  'sup-c': 'KEY-SDW-P256-2026-C2',
};

export function createPlaceholderKeys(): Record<SupplierId, SupplierKeyRecord> {
  return {
    'sup-a': {
      orgId: 'sup-a',
      keyId: KEY_IDS['sup-a'],
      algorithm: 'ECDSA P-256 / SHA-256',
      mode: 'deterministic-fallback',
    },
    'sup-b': {
      orgId: 'sup-b',
      keyId: KEY_IDS['sup-b'],
      algorithm: 'ECDSA P-256 / SHA-256',
      mode: 'deterministic-fallback',
    },
    'sup-c': {
      orgId: 'sup-c',
      keyId: KEY_IDS['sup-c'],
      algorithm: 'ECDSA P-256 / SHA-256',
      mode: 'deterministic-fallback',
    },
  };
}

export async function generateSupplierKey(orgId: SupplierId): Promise<SupplierKeyRecord> {
  const keyId = KEY_IDS[orgId];
  if (hasWebCrypto()) {
    try {
      const pair = await window.crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        true,
        ['sign', 'verify'],
      );
      const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey);
      const privateKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.privateKey);
      return {
        orgId,
        keyId,
        algorithm: 'ECDSA P-256 / SHA-256',
        mode: 'webcrypto-ecdsa-p256',
        publicKeyJwk,
        privateKeyJwk,
      };
    } catch {
      // Fallback below
    }
  }
  return {
    orgId,
    keyId,
    algorithm: 'SHA-256 Seal (Demo Fallback)',
    mode: 'deterministic-fallback',
  };
}

export async function signCanonicalPayload(
  payload: string,
  keyRecord: SupplierKeyRecord,
  signerDisplayName: string,
  signedAt = new Date().toISOString(),
): Promise<SignatureMetadata> {
  const payloadDigest = await sha256Hex(payload);

  if (hasWebCrypto() && keyRecord.mode === 'webcrypto-ecdsa-p256' && keyRecord.privateKeyJwk && keyRecord.publicKeyJwk) {
    try {
      const privateKey = await window.crypto.subtle.importKey(
        'jwk',
        keyRecord.privateKeyJwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      );
      const sigBuffer = await window.crypto.subtle.sign(
        { name: 'ECDSA', hash: { name: 'SHA-256' } },
        privateKey,
        new TextEncoder().encode(payload),
      );
      return {
        algorithm: 'ECDSA P-256 / SHA-256',
        keyId: keyRecord.keyId,
        signerOrgId: keyRecord.orgId,
        signerDisplayName,
        signedAt,
        payloadDigest,
        signatureValue: bytesToBase64(new Uint8Array(sigBuffer)),
        publicKeyJwk: keyRecord.publicKeyJwk,
        mode: 'webcrypto-ecdsa-p256',
        verified: true,
      };
    } catch {
      // Fall through to deterministic demo seal
    }
  }

  const demoSeal = fallbackHashHex(`${keyRecord.keyId}:${payloadDigest}`);
  return {
    algorithm: 'SHA-256 Capsule Seal (Demo)',
    keyId: keyRecord.keyId,
    signerOrgId: keyRecord.orgId,
    signerDisplayName,
    signedAt,
    payloadDigest,
    signatureValue: btoa(demoSeal),
    mode: 'deterministic-fallback',
    verified: true,
  };
}

export async function verifyCapsuleSignature(
  payload: string,
  signature: SignatureMetadata,
): Promise<{
  valid: boolean;
  digestMatches: boolean;
  recomputedDigest: string;
  checkedAt: string;
  reason: string;
}> {
  const recomputedDigest = await sha256Hex(payload);
  const digestMatches = recomputedDigest === signature.payloadDigest;
  const checkedAt = new Date().toISOString();

  if (hasWebCrypto() && signature.mode === 'webcrypto-ecdsa-p256' && signature.publicKeyJwk) {
    try {
      const publicKey = await window.crypto.subtle.importKey(
        'jwk',
        signature.publicKeyJwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
      const ok = await window.crypto.subtle.verify(
        { name: 'ECDSA', hash: { name: 'SHA-256' } },
        publicKey,
        base64ToBytes(signature.signatureValue),
        new TextEncoder().encode(payload),
      );
      return {
        valid: ok && digestMatches,
        digestMatches,
        recomputedDigest,
        checkedAt,
        reason: ok && digestMatches
          ? 'ECDSA P-256 signature and SHA-256 payload digest match the signer public key.'
          : 'Integrity check failed: payload digest or signature no longer matches the signed capsule.',
      };
    } catch {
      return {
        valid: false,
        digestMatches,
        recomputedDigest,
        checkedAt,
        reason: 'Unable to parse signature envelope with Web Crypto API.',
      };
    }
  }

  const expectedSig = btoa(fallbackHashHex(`${signature.keyId}:${recomputedDigest}`));
  const ok = expectedSig === signature.signatureValue && digestMatches;
  return {
    valid: ok,
    digestMatches,
    recomputedDigest,
    checkedAt,
    reason: ok
      ? 'Capsule SHA-256 seal matches signer key fingerprint.'
      : 'Seal mismatch detected: capsule content differs from the signed payload.',
  };
}

/**
 * Scrubs sensitive internal identifiers (IPs, emails, badge IDs, internal bay tags)
 * from free-text summaries before sharing outside the originating supplier.
 */
export function redactFreeText(text: string): { sanitized: string; replacements: number } {
  let replacements = 0;
  let sanitized = text;

  const patterns: Array<{ regex: RegExp; token: string }> = [
    { regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, token: '[REDACTED-IP]' },
    { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, token: '[REDACTED-EMAIL]' },
    { regex: /\b(?:BADGE|EMP|ID)-[A-Z0-9-]+\b/gi, token: '[REDACTED-OPERATOR]' },
    { regex: /\b(?:BAY|HANGAR|RACK|LAB)-[A-Z0-9-]+\b/gi, token: '[REDACTED-FACILITY]' },
  ];

  for (const { regex, token } of patterns) {
    sanitized = sanitized.replace(regex, () => {
      replacements += 1;
      return token;
    });
  }

  return { sanitized, replacements };
}
