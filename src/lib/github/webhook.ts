import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AnalysisResultPayload } from '../../types/report.ts';

export const DIFFPULSE_COMMENT_MARKER = '<!-- diffpulse-report -->';

/**
 * Verifies GitHub X-Hub-Signature-256 on raw request bytes using constant-time comparison.
 */
export function verifyGitHubWebhookSignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string
): boolean {
  if (!signature || !secret || !signature.startsWith('sha256=')) {
    return false;
  }
  const expected =
    'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Generates an idempotent, sanitized GitHub PR comment Markdown body.
 * Never includes raw secret values or sensitive source snippets.
 */
export function formatPrCommentMarkdown(
  result: AnalysisResultPayload,
  reportUrl: string
): string {
  const scoreDisplay =
    result.readiness.score !== null ? `${result.readiness.score}/100` : 'Provisional';
  const highRiskCount = result.securityFindings.filter(
    (f) => f.severity === 'critical' || f.severity === 'high'
  ).length;
  const depVulnCount = result.dependencyAudit.advisories.length;
  const suggestedTestsCount = result.aiReview.suggestedTests.length;

  const summaryLine =
    result.aiReview.status === 'completed' && result.aiReview.summary
      ? result.aiReview.summary
      : `Static analysis completed across ${result.coverage.analyzedSourceFiles} source files.`;

  return [
    DIFFPULSE_COMMENT_MARKER,
    `### DiffPulse Analysis Report — ${scoreDisplay}`,
    '',
    `**${result.readiness.interpretation}.** Changed functions: **${result.changedFunctions.length}** · Impacted files: **${result.metrics.impactedUnchangedFiles}** · High-risk findings: **${highRiskCount}** · Dependency vulnerabilities: **${depVulnCount}** · Suggested tests: **${suggestedTestsCount}**.`,
    '',
    summaryLine,
    '',
    `[View interactive blast-radius report](${reportUrl})`,
    '',
    '<sub>Static and optional AI-assisted analysis; human review and testing remain required. No raw secret values or sensitive code are posted in comments.</sub>',
  ].join('\n');
}
