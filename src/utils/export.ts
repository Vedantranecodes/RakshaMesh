import type { ComponentPassport, IncidentCapsule, Organisation } from '../types/domain';
import { computeComponentRisk, formatUtcTime, getPlaybookProgress } from './risk';

/**
 * Neutralizes spreadsheet/markdown-injection risk in untrusted text fields
 * before serializing human-readable summaries.
 */
function sanitizeMarkdownInline(input: string): string {
  return input.replace(/[<>]/g, (ch) => (ch === '<' ? '&lt;' : '&gt;')).replace(/[\r\n]+/g, ' ');
}

export function checkSummaryForLeakage(
  incident: IncidentCapsule,
  serializedText: string,
  originatorRawValues: Array<{ label: string; originalValue: string }> = [],
): { clean: boolean; leakedLabels: string[] } {
  const lower = serializedText.toLowerCase();
  const leakedLabels: string[] = [];

  for (const field of originatorRawValues) {
    const raw = field.originalValue.trim().toLowerCase();
    if (raw.length >= 4 && lower.includes(raw)) {
      leakedLabels.push(field.label);
    }
  }

  // Always verify shared exports never contain common unredacted internal tokens
  if (/\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/.test(serializedText)) {
    leakedLabels.push('Unredacted IPv4 address');
  }
  if (/\b(?:BADGE|EMP|STAFF)-[A-Z0-9-]+\b/i.test(serializedText)) {
    leakedLabels.push('Unredacted operator badge ID');
  }
  if (/\b(?:BAY|HANGAR|RACK|LAB)-[A-Z0-9-]+\b/i.test(serializedText)) {
    leakedLabels.push('Unredacted facility tag');
  }
  if (lower.includes('originalvalue') || lower.includes('affectedassetinternal') || lower.includes('privatekeyjwk')) {
    leakedLabels.push(`Raw schema key in ${incident.id}`);
  }

  return { clean: leakedLabels.length === 0, leakedLabels };
}

export function buildStructuredSummaryPayload(
  incident: IncidentCapsule,
  component: ComponentPassport | undefined,
  orgs: Organisation[],
  allIncidents: IncidentCapsule[],
) {
  const orgMap = new Map(orgs.map((o) => [o.id, o]));
  const risk = component ? computeComponentRisk(component, allIncidents) : undefined;
  const progress = getPlaybookProgress(incident);

  return {
    schema: 'rakshamesh.incident-summary.v1',
    generatedAt: new Date().toISOString(),
    classification: `${incident.tlp} · SYNTHETIC DEMO DATA (UNCLASSIFIED)`,
    defensiveUseOnly: true,
    capsule: {
      id: incident.id,
      capsuleHash: incident.capsuleHash,
      title: incident.title,
      eventType: incident.eventType,
      severity: incident.severity,
      status: incident.status,
      syncState: incident.syncState,
      detectedAt: incident.detectedAt,
      updatedAt: incident.updatedAt,
      reporterAlias: incident.reporterAlias,
      affectedAssetAlias: incident.affectedAssetAlias,
      redactedSummary: incident.summary,
    },
    privacyAndRedaction: {
      policy: incident.redactionStatus.policyName,
      redactedFieldCount: incident.redactionStatus.redactedFieldCount,
      piiRemoved: incident.redactionStatus.piiRemoved,
      topologyMasked: incident.redactionStatus.topologyMasked,
      manifestHash: incident.redactionStatus.manifestHash,
      redactedFields: incident.redactionStatus.fields.map((f) => ({
        field: f.field,
        label: f.label,
        reason: f.reason,
        sharedValue: f.redactedValue,
      })),
    },
    signature: {
      algorithm: incident.signature.algorithm,
      keyId: incident.signature.keyId,
      signerAlias: incident.reporterAlias,
      signedAt: incident.signature.signedAt,
      payloadDigest: incident.signature.payloadDigest,
      verified: incident.signature.verified,
    },
    affectedComponent: component
      ? {
          id: component.id,
          name: component.name,
          version: component.version,
          kind: component.kind,
          originSupplier: component.originSupplier,
          sbomId: component.sbomId,
          sha256: component.sha256,
          computedRiskScore: risk?.score ?? component.baseRiskScore,
          riskTier: risk?.tier ?? 'moderate',
          affectedOrganisations: component.deployments.map((d) => ({
            orgCode: orgMap.get(d.supplierId)?.code ?? d.supplierId,
            orgName: orgMap.get(d.supplierId)?.name ?? d.supplierId,
            versionDeployed: d.versionDeployed,
            unitCount: d.unitCount,
          })),
        }
      : null,
    partnerWarnings: incident.partnerWarnings.map((w) => ({
      organisation: orgMap.get(w.supplierId)?.name ?? w.supplierId,
      code: orgMap.get(w.supplierId)?.code ?? w.supplierId,
      status: w.status,
      issuedAt: w.issuedAt,
      acknowledgedAt: w.acknowledgedAt ?? null,
      reason: w.reason,
    })),
    indicators: incident.indicators.map((ind) => ({
      type: ind.type,
      value: ind.value,
      confidence: ind.confidence,
      note: ind.note,
    })),
    responsePlaybook: {
      completedSteps: progress.completed,
      totalSteps: progress.total,
      percentComplete: progress.percent,
      steps: incident.playbook.map((s) => ({
        stage: s.stage,
        title: s.title,
        completed: s.completed,
        completedAt: s.completedAt ?? null,
        ownerRole: s.ownerRole,
        note: s.note || null,
      })),
    },
    timeline: incident.timeline.map((t) => ({
      timestamp: t.timestamp,
      actor: t.actor,
      kind: t.kind,
      message: t.message,
      syncState: t.syncState,
    })),
  };
}

export function buildMarkdownSummary(
  incident: IncidentCapsule,
  component: ComponentPassport | undefined,
  orgs: Organisation[],
  allIncidents: IncidentCapsule[],
): string {
  const orgMap = new Map(orgs.map((o) => [o.id, o]));
  const risk = component ? computeComponentRisk(component, allIncidents) : undefined;
  const progress = getPlaybookProgress(incident);

  const warningLines =
    incident.partnerWarnings.length === 0
      ? '- No partner suppliers share this component.'
      : incident.partnerWarnings
          .map(
            (w) =>
              `- **${sanitizeMarkdownInline(orgMap.get(w.supplierId)?.name ?? w.supplierId)}** (${w.status.toUpperCase()}): ${sanitizeMarkdownInline(w.reason)}`,
          )
          .join('\n');

  const indicatorLines = incident.indicators
    .map(
      (ind) =>
        `- \`${ind.type}\` (${ind.confidence}): \`${sanitizeMarkdownInline(ind.value)}\` — ${sanitizeMarkdownInline(ind.note)}`,
    )
    .join('\n');

  const playbookLines = incident.playbook
    .map(
      (s) =>
        `- [${s.completed ? 'x' : ' '}] **${s.stage.toUpperCase()}** — ${sanitizeMarkdownInline(s.title)}${s.note ? ` _(Note: ${sanitizeMarkdownInline(s.note)})_` : ''}`,
    )
    .join('\n');

  const timelineLines = incident.timeline
    .map(
      (t) =>
        `- **${formatUtcTime(t.timestamp)}** · ${sanitizeMarkdownInline(t.actor)}: ${sanitizeMarkdownInline(t.message)}`,
    )
    .join('\n');

  return `# RakshaMesh Structured Incident Summary — ${incident.id}

> **Classification:** ${incident.tlp} · SYNTHETIC DEMO DATA (UNCLASSIFIED)
> **Scope:** Defensive use only. Internal hostnames, IPs, facility tags, and operator IDs are redacted.

## Overview
- **Title:** ${sanitizeMarkdownInline(incident.title)}
- **Event Type:** ${sanitizeMarkdownInline(incident.eventType)}
- **Severity:** ${incident.severity.toUpperCase()}
- **Status:** ${incident.status.toUpperCase()}
- **Sync State:** ${incident.syncState.toUpperCase()}
- **Reporter Alias:** ${sanitizeMarkdownInline(incident.reporterAlias)}
- **Affected Asset (Redacted):** ${sanitizeMarkdownInline(incident.affectedAssetAlias)}
- **Detected:** ${formatUtcTime(incident.detectedAt)}
- **Summary:** ${sanitizeMarkdownInline(incident.summary)}

## Privacy & Redaction Status
- **Policy:** ${incident.redactionStatus.policyName}
- **Redacted Fields:** ${incident.redactionStatus.redactedFieldCount}
- **PII Removed:** ${incident.redactionStatus.piiRemoved ? 'Yes' : 'No'}
- **Topology Masked:** ${incident.redactionStatus.topologyMasked ? 'Yes' : 'No'}
- **Redaction Manifest:** \`${incident.redactionStatus.manifestHash}\`

## Cryptographic Signature
- **Algorithm:** ${incident.signature.algorithm}
- **Key ID:** \`${incident.signature.keyId}\`
- **Payload Digest (SHA-256):** \`${incident.signature.payloadDigest}\`
- **Signed At:** ${formatUtcTime(incident.signature.signedAt)}
- **Verification State:** ${incident.signature.verified ? 'VERIFIED' : 'REVIEW REQUIRED'}

## Shared Component Exposure
${
  component
    ? `- **Component:** ${sanitizeMarkdownInline(component.name)} ${component.version} (${component.kind})
- **Origin Supplier:** ${sanitizeMarkdownInline(component.originSupplier)}
- **SBOM ID:** \`${component.sbomId}\`
- **SHA-256:** \`${component.sha256}\`
- **Computed Risk Score:** ${risk?.score ?? component.baseRiskScore}/100 (${(risk?.tier ?? 'moderate').toUpperCase()})`
    : '- Component record unavailable.'
}

## Partner Warnings Issued
${warningLines}

## Defensive Indicators
${indicatorLines}

## Response Playbook (${progress.completed}/${progress.total} · ${progress.percent}%)
${playbookLines}

## Capsule Timeline
${timelineLines}
`;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
