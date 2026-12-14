import type {
  ComponentPassport,
  IncidentCapsule,
  OrgId,
  Organisation,
  RiskTier,
  Severity,
} from '../types/domain';

export function severityWeight(severity: Severity): number {
  switch (severity) {
    case 'critical':
      return 34;
    case 'high':
      return 24;
    case 'moderate':
      return 14;
    case 'low':
      return 6;
  }
}

export function scoreToTier(score: number): RiskTier {
  if (score >= 75) return 'critical';
  if (score >= 55) return 'high';
  if (score >= 30) return 'moderate';
  return 'low';
}

export function computeComponentRisk(
  component: ComponentPassport,
  incidents: IncidentCapsule[],
): {
  score: number;
  tier: RiskTier;
  activeIncidentCount: number;
  sharedOrgCount: number;
  factors: Array<{ label: string; delta: number; note: string }>;
} {
  const sharedOrgCount = component.deployments.length;
  const linkedActive = incidents.filter(
    (inc) => inc.componentId === component.id && inc.status !== 'resolved',
  );
  const factors: Array<{ label: string; delta: number; note: string }> = [
    {
      label: 'Baseline profile',
      delta: component.baseRiskScore,
      note: `${component.kind === 'firmware' ? 'Hardware-adjacent firmware' : 'Software package'} baseline`,
    },
  ];

  let score = component.baseRiskScore;

  if (sharedOrgCount >= 3) {
    score += 18;
    factors.push({
      label: 'Cross-supplier blast radius',
      delta: 18,
      note: `Shared across all ${sharedOrgCount} defence suppliers`,
    });
  } else if (sharedOrgCount === 2) {
    score += 10;
    factors.push({
      label: 'Shared dependency exposure',
      delta: 10,
      note: 'Deployed by 2 suppliers',
    });
  }

  for (const inc of linkedActive) {
    const statusFactor = inc.status === 'contained' ? 0.5 : inc.status === 'investigating' ? 0.9 : 1;
    const impact = Math.round(severityWeight(inc.severity) * statusFactor);
    score += impact;
    factors.push({
      label: `Active incident ${inc.id}`,
      delta: impact,
      note: `${inc.severity.toUpperCase()} · ${inc.status}`,
    });
  }

  if (component.buildSignatureStatus === 'mismatch') {
    score += 14;
    factors.push({
      label: 'Build digest mismatch',
      delta: 14,
      note: 'Integrity verification requires review',
    });
  }

  if (component.patchAvailable) {
    score = Math.max(0, score - 4);
    factors.push({
      label: 'Verified update staged',
      delta: -4,
      note: component.recommendedVersion
        ? `Upgrade path available (${component.recommendedVersion})`
        : 'Mitigation release available',
    });
  }

  const bounded = Math.max(5, Math.min(99, score));
  return {
    score: bounded,
    tier: scoreToTier(bounded),
    activeIncidentCount: linkedActive.length,
    sharedOrgCount,
    factors,
  };
}

export function computeOverallRiskScore(
  components: ComponentPassport[],
  incidents: IncidentCapsule[],
): {
  score: number;
  tier: RiskTier;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  pendingWarnings: number;
} {
  const activeIncidents = incidents.filter((inc) => inc.status !== 'resolved');
  const criticalCount = activeIncidents.filter((inc) => inc.severity === 'critical').length;
  const highCount = activeIncidents.filter((inc) => inc.severity === 'high').length;
  const pendingWarnings = activeIncidents.reduce(
    (sum, inc) => sum + inc.partnerWarnings.filter((w) => w.status === 'pending').length,
    0,
  );

  const componentScores = components.map((c) => computeComponentRisk(c, incidents).score);
  const topTwoAvg =
    componentScores
      .slice()
      .sort((a, b) => b - a)
      .slice(0, 2)
      .reduce((a, b) => a + b, 0) / Math.max(1, Math.min(2, componentScores.length));

  const incidentBoost =
    activeIncidents.reduce((sum, inc) => {
      const mult = inc.status === 'contained' ? 0.35 : inc.status === 'investigating' ? 0.7 : 0.85;
      return sum + severityWeight(inc.severity) * mult;
    }, 0) * 0.45;

  const warningPenalty = Math.min(12, pendingWarnings * 3);
  const raw = Math.round(topTwoAvg * 0.62 + incidentBoost + warningPenalty);
  const score = Math.max(8, Math.min(98, raw));

  return {
    score,
    tier: scoreToTier(score),
    activeCount: activeIncidents.length,
    criticalCount,
    highCount,
    pendingWarnings,
  };
}

export function canSeeUnredactedFields(activeActor: OrgId, originOrgId: OrgId): boolean {
  return activeActor === originOrgId;
}

export function formatUtcTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  } catch {
    return iso;
  }
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return 'just now';
  if (ms < 0) return 'just now';
  const sec = Math.floor(ms / 1000);
  if (sec < 45) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function getOrgById(orgs: Organisation[], id: OrgId): Organisation {
  const found = orgs.find((o) => o.id === id);
  return found ?? orgs[0];
}

export function getPlaybookProgress(incident: IncidentCapsule): {
  completed: number;
  total: number;
  percent: number;
} {
  const total = incident.playbook.length;
  const completed = incident.playbook.filter((s) => s.completed).length;
  return {
    completed,
    total,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
  };
}
