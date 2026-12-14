import type { PrivacyFinding } from '../types/domain';

const CODENAME_EXCLUSIONS = new Set([
  'SHA-256',
  'ECDSA',
  'P-256',
  'TLP',
  'AMBER',
  'GREEN',
  'CLEAR',
  'UTC',
  'HTTP',
  'SBOM',
  'RTOS',
  'HSM',
  'CAN',
  'SDK',
  'LTS',
  'VLAN',
  'CRL',
  'NDCCC',
  'ASTRARTOS',
  'NAVLINK',
  'CRYPTOVAULT',
  'RADARBUS',
  'SKYGUARD',
  'FLIGHTMUX',
  'HULLWATCH',
  'REDACTED',
  'IP',
  'EMAIL',
  'OPERATOR',
  'FACILITY',
  'HOST',
  'TOKEN',
  'SECRET',
  'PHONE',
  'PATH',
  'ASSET',
  'BLOCKED',
]);

function shannonEntropy(str: string): number {
  const counts = new Map<string, number>();
  for (const ch of str) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / str.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Client-side mirror of the server heuristic prose sensitivity scanner.
 * Server re-runs this exact gate authoritatively on POST /api/incidents.
 */
export function scanProseSensitivity(text: string): PrivacyFinding[] {
  const cleaned = text.replace(/\[REDACTED-[A-Z0-9-]+\]/g, ' ');
  const findings: PrivacyFinding[] = [];
  const seen = new Set<string>();

  const push = (kind: PrivacyFinding['kind'], sample: string, message: string) => {
    const key = `${kind}:${sample.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ kind, sample, message });
  };

  const codenameRe = /\b(?:Project|Operation|Codename|Exercise)\s+([A-Z][A-Za-z0-9-]{2,})/g;
  let m: RegExpExecArray | null;
  while ((m = codenameRe.exec(cleaned)) !== null) {
    push('codename', m[0], 'Possible programme or operation codename detected.');
  }

  const nameRe =
    /\b(?:Mr\.|Ms\.|Mrs\.|Dr\.|Capt\.|Maj\.|Col\.|reported by|contact|owner)\s+([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
  while ((m = nameRe.exec(cleaned)) !== null) {
    push('person_name', m[1], 'Possible personal name detected — confirm anonymisation.');
  }

  const capsRe = /\b[A-Z]{5,}(?:-[A-Z0-9]+)?\b/g;
  while ((m = capsRe.exec(cleaned)) !== null) {
    const token = m[0];
    if (CODENAME_EXCLUSIONS.has(token) || CODENAME_EXCLUSIONS.has(token.split('-')[0])) continue;
    if (token.startsWith('SBOM-') || token.startsWith('INC-') || token.startsWith('KEY-')) continue;
    push(
      'codeword',
      token,
      'Unlisted uppercase identifier — verify it is not a secret tag or codename.',
    );
  }

  const idRe = /\b\d{6,14}\b/g;
  while ((m = idRe.exec(cleaned)) !== null) {
    push('numeric_id', m[0], 'Long numeric identifier detected (possible serial/account/badge number).');
  }

  const entropyRe = /\b[A-Za-z0-9+/=_-]{24,}\b/g;
  while ((m = entropyRe.exec(cleaned)) !== null) {
    const candidate = m[0];
    if (/^[0-9a-f]{64}$/i.test(candidate)) continue;
    if (shannonEntropy(candidate) >= 3.8) {
      push(
        'high_entropy',
        `${candidate.slice(0, 10)}…`,
        'High-entropy string detected — confirm it is not a credential.',
      );
    }
  }

  return findings;
}

export function parseBlocklist(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3)
    .slice(0, 20);
}
