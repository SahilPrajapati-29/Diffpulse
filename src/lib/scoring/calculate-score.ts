import type { SecurityFinding, DependencyAuditResult } from '../../types/finding.ts';
import type { ReadinessScoreResult } from '../../types/report.ts';

export const SCORING_METHODOLOGY_VERSION = 'v1.0.0';

function severityWeightedFactor(
  items: Array<{ severity: 'critical' | 'high' | 'medium' | 'low' }>
): { value: number; counts: { critical: number; high: number; medium: number; low: number } } {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const item of items) {
    counts[item.severity] += 1;
  }
  const raw =
    (10 * counts.critical + 5 * counts.high + 2 * counts.medium + counts.low) / 20;
  return {
    value: Math.min(1, Number(raw.toFixed(4))),
    counts,
  };
}

export interface ScoreCalculationInput {
  staticSecurityFindings: SecurityFinding[];
  dependencyAudit: DependencyAuditResult;
  impactedUnchangedFiles: number;
  addedSourceLines: number;
  deletedSourceLines: number;
  snapshotAvailable: boolean;
}

/**
 * Computes the deterministic, versioned Merge Readiness Score (Section 12 of blueprint).
 * R = 0.35*S + 0.30*B + 0.20*D + 0.15*C
 * Readiness = round(100 * (1 - R))
 * Caps at 39 if any high-confidence critical static security or dependency finding exists.
 * Never counts OSV findings twice and marks score provisional when essential data is unavailable.
 */
export function calculateMergeReadinessScore(
  input: ScoreCalculationInput
): ReadinessScoreResult {
  // Only static source findings go into Security S (never double-count OSV)
  const sourceFindings = input.staticSecurityFindings.filter((f) => f.source === 'static');
  const sec = severityWeightedFactor(sourceFindings);

  // Blast radius B = min(1, impacted unchanged files / 20)
  const blastVal = Math.min(1, Number((input.impactedUnchangedFiles / 20).toFixed(4)));

  // Dependency risk D = same severity-weighted formula on OSV advisories
  const dep = severityWeightedFactor(input.dependencyAudit.advisories);

  // Change complexity C = min(1, (added + deleted source lines) / 1000)
  const totalLines = input.addedSourceLines + input.deletedSourceLines;
  const compVal = Math.min(1, Number((totalLines / 1000).toFixed(4)));

  const wSec = Number((0.35 * sec.value).toFixed(4));
  const wBlast = Number((0.3 * blastVal).toFixed(4));
  const wDep = Number((0.2 * dep.value).toFixed(4));
  const wComp = Number((0.15 * compVal).toFixed(4));

  const riskValue = Math.min(1, Number((wSec + wBlast + wDep + wComp).toFixed(4)));
  let score = Math.round(100 * (1 - riskValue));

  const hasHighConfidenceCriticalStatic = sourceFindings.some(
    (f) => f.severity === 'critical' && f.confidence === 'high'
  );
  const hasCriticalDependency = input.dependencyAudit.advisories.some(
    (a) => a.severity === 'critical'
  );

  let cappedByCritical = false;
  if ((hasHighConfidenceCriticalStatic || hasCriticalDependency) && score > 39) {
    score = 39;
    cappedByCritical = true;
  }

  const provisionalReasons: string[] = [];
  if (!input.snapshotAvailable) {
    provisionalReasons.push(
      'Repository snapshot was unavailable; blast-radius coverage is limited to PR changed files.'
    );
  }
  if (input.dependencyAudit.status === 'unavailable') {
    provisionalReasons.push(
      'OSV vulnerability lookup was unavailable; dependency risk could not be fully evaluated.'
    );
  } else if (input.dependencyAudit.unresolvedRanges.length > 0) {
    provisionalReasons.push(
      `${input.dependencyAudit.unresolvedRanges.length} dependency version range(s) had no resolved lockfile entry.`
    );
  }

  const provisional = provisionalReasons.length > 0;

  let interpretation: ReadinessScoreResult['interpretation'];
  if (score >= 80) {
    interpretation = 'Lower detected risk';
  } else if (score >= 60) {
    interpretation = 'Manual review recommended';
  } else if (score >= 40) {
    interpretation = 'High-risk changes';
  } else {
    interpretation = 'Critical review required';
  }

  return {
    score,
    interpretation,
    riskValue,
    cappedByCritical,
    provisional,
    provisionalReasons,
    methodologyVersion: SCORING_METHODOLOGY_VERSION,
    breakdown: {
      security: {
        value: sec.value,
        weight: 0.35,
        weighted: wSec,
        detail: `${sec.counts.critical}C / ${sec.counts.high}H / ${sec.counts.medium}M / ${sec.counts.low}L static findings`,
      },
      blastRadius: {
        value: blastVal,
        weight: 0.3,
        weighted: wBlast,
        detail: `${input.impactedUnchangedFiles} impacted unchanged file(s)`,
      },
      dependencyRisk: {
        value: dep.value,
        weight: 0.2,
        weighted: wDep,
        detail: `${input.dependencyAudit.advisories.length} known OSV advisory(ies)`,
      },
      complexity: {
        value: compVal,
        weight: 0.15,
        weighted: wComp,
        detail: `${totalLines} added + deleted lines`,
      },
    },
  };
}
