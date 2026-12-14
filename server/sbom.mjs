import crypto from 'node:crypto';
import { sanitizeText } from './security.mjs';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenKeys(value) {
  if (!value || typeof value !== 'object') return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys(value[key])) return true;
  }
  return false;
}

function normalizeHash(rawHash, seedText) {
  const cleaned = sanitizeText(rawHash, 128).toLowerCase();
  if (/^[0-9a-f]{64}$/.test(cleaned)) return cleaned;
  return crypto.createHash('sha256').update(seedText).digest('hex');
}

function slugId(prefix, name, version) {
  const slug = `${name}-${version}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 26);
  return `${prefix}-${slug || crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Safely parses CycloneDX 1.5 JSON or SPDX 2.3 JSON SBOM payloads into
 * RakshaMesh ComponentPassport records bound to the uploading supplier.
 */
export function parseSbomDocument(doc, uploaderOrg) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw Object.assign(new Error('SBOM must be a JSON object.'), { status: 400 });
  }
  if (hasForbiddenKeys(doc)) {
    throw Object.assign(new Error('Rejected SBOM containing unsafe object keys.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const parsed = [];

  if (doc.bomFormat === 'CycloneDX' && Array.isArray(doc.components)) {
    const spec = sanitizeText(String(doc.specVersion ?? '1.5'), 12) || '1.5';
    const items = doc.components.slice(0, 25);
    for (const item of items) {
      const name = sanitizeText(item?.name, 80);
      if (!name) continue;
      const version = sanitizeText(item?.version, 32) || 'v1.0.0';
      const kind = item?.type === 'firmware' || item?.type === 'device' ? 'firmware' : 'software';
      const shaEntry = Array.isArray(item?.hashes)
        ? item.hashes.find((h) => String(h?.alg ?? '').toUpperCase() === 'SHA-256')
        : undefined;
      const sha256 = normalizeHash(shaEntry?.content, `${name}:${version}:${uploaderOrg.id}`);
      const id = slugId('sbom', name, version);
      parsed.push({
        id,
        name,
        version,
        kind,
        category: sanitizeText(item?.group, 60) || (kind === 'firmware' ? 'Imported Firmware' : 'Imported Software'),
        originSupplier: sanitizeText(item?.supplier?.name || item?.publisher, 80) || uploaderOrg.name,
        maintainerOrgId: uploaderOrg.id,
        sbomFormat: `CycloneDX ${spec}`,
        sbomId: sanitizeText(item?.['bom-ref'] || doc?.serialNumber, 48) || `CDX-${id.toUpperCase()}`,
        sha256,
        buildSignatureStatus: shaEntry ? 'verified' : 'review',
        baseRiskScore: kind === 'firmware' ? 28 : 20,
        patchAvailable: false,
        description:
          sanitizeText(item?.description, 260) ||
          `Imported from CycloneDX ${spec} SBOM uploaded by ${uploaderOrg.name}.`,
        deployment: {
          supplierId: uploaderOrg.id,
          environment: 'Imported SBOM Inventory',
          versionDeployed: version,
          unitCount: 10,
          lastVerifiedAt: now,
        },
      });
    }
  } else if (typeof doc.spdxVersion === 'string' && Array.isArray(doc.packages)) {
    const spec = sanitizeText(doc.spdxVersion.replace(/^SPDX-/i, ''), 12) || '2.3';
    const items = doc.packages.slice(0, 25);
    for (const pkg of items) {
      const name = sanitizeText(pkg?.name, 80);
      if (!name) continue;
      const version = sanitizeText(pkg?.versionInfo, 32) || 'v1.0.0';
      const kind = /firmware|bootloader|bios|rtos/i.test(`${name} ${pkg?.description ?? ''}`) ? 'firmware' : 'software';
      const shaEntry = Array.isArray(pkg?.checksums)
        ? pkg.checksums.find((c) => String(c?.algorithm ?? '').toUpperCase() === 'SHA256')
        : undefined;
      const sha256 = normalizeHash(shaEntry?.checksumValue, `${name}:${version}:${uploaderOrg.id}`);
      const id = slugId('sbom', name, version);
      parsed.push({
        id,
        name,
        version,
        kind,
        category: kind === 'firmware' ? 'Imported Firmware' : 'Imported Software',
        originSupplier: sanitizeText(String(pkg?.supplier ?? '').replace(/^Organization:\s*/i, ''), 80) || uploaderOrg.name,
        maintainerOrgId: uploaderOrg.id,
        sbomFormat: `SPDX ${spec}`,
        sbomId: sanitizeText(pkg?.SPDXID, 48) || `SPDX-${id.toUpperCase()}`,
        sha256,
        buildSignatureStatus: shaEntry ? 'verified' : 'review',
        baseRiskScore: kind === 'firmware' ? 28 : 20,
        patchAvailable: false,
        description:
          sanitizeText(pkg?.description || pkg?.summary, 260) ||
          `Imported from SPDX ${spec} SBOM uploaded by ${uploaderOrg.name}.`,
        deployment: {
          supplierId: uploaderOrg.id,
          environment: 'Imported SBOM Inventory',
          versionDeployed: version,
          unitCount: 10,
          lastVerifiedAt: now,
        },
      });
    }
  } else {
    throw Object.assign(
      new Error('Unsupported format. Upload a CycloneDX JSON (bomFormat: "CycloneDX") or SPDX JSON (spdxVersion) document.'),
      { status: 400 },
    );
  }

  if (parsed.length === 0) {
    throw Object.assign(new Error('No valid components/packages found in the uploaded SBOM.'), { status: 400 });
  }

  return parsed;
}
