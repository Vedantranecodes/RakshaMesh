import type { ComponentPassport, IncidentCapsule, Organisation } from '../types/domain';
import { computeComponentRisk, formatUtcTime, getPlaybookProgress } from './risk';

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
              `- **${orgMap.get(w.supplierId)?.name ?? w.supplierId}** (${w.status.toUpperCase()}): ${w.reason}`,
          )
          .join('\n');

  const indicatorLines = incident.indicators
    .map((ind) => `- \`${ind.type}\` (${ind.confidence}): \`${ind.value}\` — ${ind.note}`)
    .join('\n');

  const playbookLines = incident.playbook
    .map((s) => `- [${s.completed ? 'x' : ' '}] **${s.stage.toUpperCase()}** — ${s.title}${s.note ? ` _(Note: ${s.note})_` : ''}`)
    .join('\n');

  const timelineLines = incident.timeline
    .map((t) => `- **${formatUtcTime(t.timestamp)}** · ${t.actor}: ${t.message}`)
    .join('\n');

  return `# RakshaMesh Structured Incident Summary — ${incident.id}

> **Classification:** ${incident.tlp} · SYNTHETIC DEMO DATA (UNCLASSIFIED)
> **Scope:** Defensive use only. Internal hostnames, IPs, facility tags, and operator IDs are redacted.

## Overview
- **Title:** ${incident.title}
- **Severity:** ${incident.severity.toUpperCase()}
- **Status:** ${incident.status.toUpperCase()}
- **Sync State:** ${incident.syncState.toUpperCase()}
- **Reporter Alias:** ${incident.reporterAlias}
- **Affected Asset (Redacted):** ${incident.affectedAssetAlias}
- **Detected:** ${formatUtcTime(incident.detectedAt)}
- **Summary:** ${incident.summary}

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
    ? `- **Component:** ${component.name} ${component.version} (${component.kind})
- **Origin Supplier:** ${component.originSupplier}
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
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
