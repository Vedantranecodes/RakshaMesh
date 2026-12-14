/**
 * Transparent statistical anomaly-scoring engine for defensive supply-chain telemetry.
 * Computes robust z-score deviations against seeded healthy baseline distributions
 * (defensive-only: no exploit generation or offensive signatures).
 */

const BASELINES = {
  pollIntervalSec: { mean: 300, std: 25, label: 'Heartbeat poll interval' },
  checksumMismatchCount: { mean: 0, std: 0.4, label: 'Golden-image checksum mismatches' },
  failedVerifyCount: { mean: 0.1, std: 0.6, label: 'Signature verification failures' },
  crlAgeDays: { mean: 7, std: 6, label: 'Offline CRL / trust-store age' },
  configDriftScore: { mean: 4, std: 5, label: 'Configuration drift magnitude' },
};

export function inferTelemetryFromDraft(draft) {
  if (draft.telemetry) return draft.telemetry;
  return {
    pollIntervalSec: draft.indicatorType === 'telemetry_anomaly' ? 18 : 300,
    checksumMismatchCount:
      draft.indicatorType === 'checksum_drift'
        ? 3
        : draft.indicatorType === 'signature_mismatch'
          ? 2
          : 0,
    failedVerifyCount: draft.indicatorType === 'signature_mismatch' ? 4 : draft.indicatorType === 'checksum_drift' ? 2 : 0,
    crlAgeDays: draft.indicatorType === 'policy_violation' ? 41 : 6,
    configDriftScore: draft.indicatorType === 'config_deviation' ? 52 : draft.severity === 'critical' ? 45 : draft.severity === 'high' ? 30 : 12,
  };
}

export function scoreTelemetryAnomaly(metrics) {
  const features = [
    {
      key: 'pollIntervalSec',
      value: Number(metrics.pollIntervalSec ?? 300),
      weight: 0.22,
      direction: 'abs',
    },
    {
      key: 'checksumMismatchCount',
      value: Number(metrics.checksumMismatchCount ?? 0),
      weight: 0.30,
      direction: 'high',
    },
    {
      key: 'failedVerifyCount',
      value: Number(metrics.failedVerifyCount ?? 0),
      weight: 0.20,
      direction: 'high',
    },
    {
      key: 'crlAgeDays',
      value: Number(metrics.crlAgeDays ?? 7),
      weight: 0.10,
      direction: 'high',
    },
    {
      key: 'configDriftScore',
      value: Number(metrics.configDriftScore ?? 0),
      weight: 0.18,
      direction: 'high',
    },
  ];

  let weightedRisk = 0;
  const contributions = [];

  for (const feat of features) {
    const base = BASELINES[feat.key];
    const rawZ = (feat.value - base.mean) / base.std;
    const effectiveZ = feat.direction === 'abs' ? Math.abs(rawZ) : Math.max(0, rawZ);
    const normalized = Math.min(1, effectiveZ / 6); // z >= 6 saturates feature risk
    const points = Math.round(normalized * feat.weight * 100);
    weightedRisk += points;
    contributions.push({
      feature: base.label,
      observed: feat.value,
      baseline: `${base.mean} ± ${base.std}`,
      zScore: Number(effectiveZ.toFixed(2)),
      contribution: points,
    });
  }

  const score = Math.max(2, Math.min(99, Math.round(weightedRisk)));
  const tier = score >= 75 ? 'critical' : score >= 55 ? 'high' : score >= 30 ? 'moderate' : 'low';

  return {
    model: 'RakshaMesh Statistical Z-Score Scorer v1.0',
    score,
    tier,
    evaluatedAt: new Date().toISOString(),
    contributions: contributions.sort((a, b) => b.contribution - a.contribution),
  };
}
