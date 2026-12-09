import React, { useMemo, useState } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  ShieldAlert,
  Package,
  GitBranch,
  Cpu,
  FlaskConical,
  Trash2,
  ThumbsUp,
  ThumbsDown,
} from 'lucide-react';
import type { ReportRecordResponse } from '../../types/report.ts';
import type { Severity } from '../../types/finding.ts';
import { BlastRadiusGraph } from '../graph/BlastRadiusGraph.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { navigate } from '../../lib/router.ts';

interface ReportDashboardProps {
  report: ReportRecordResponse;
}

type TabKey = 'overview' | 'graph' | 'security' | 'ai' | 'tests';

function scoreColorClass(score: number | null): string {
  if (score === null) return 'text-[#9FB1BE]';
  if (score >= 80) return 'text-emerald-400';
  if (score >= 60) return 'text-amber-300';
  if (score >= 40) return 'text-orange-400';
  return 'text-red-400';
}

function severityTextClass(sev: Severity): string {
  if (sev === 'critical') return 'text-red-400';
  if (sev === 'high') return 'text-orange-300';
  if (sev === 'medium') return 'text-amber-300';
  return 'text-sky-300';
}

export function ReportDashboard({ report }: ReportDashboardProps) {
  const result = report.result!;
  const { getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [copiedLink, setCopiedLink] = useState(false);
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [copiedTestIdx, setCopiedTestIdx] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Feedback form state
  const [feedbackVote, setFeedbackVote] = useState<boolean | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const filteredFindings = useMemo(() => {
    if (severityFilter === 'all') return result.securityFindings;
    return result.securityFindings.filter((f) => f.severity === severityFilter);
  }, [result.securityFindings, severityFilter]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
  };

  const handleDeleteReport = async () => {
    if (!report.canDelete || deleting) return;
    setDeleting(true);
    try {
      const token = await getIdToken();
      const resp = await fetch(`/api/reports/${encodeURIComponent(report.id)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (resp.ok) {
        navigate('/history');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (feedbackVote === null) return;
    setFeedbackError(null);

    if (result.isDemo) {
      setFeedbackSubmitted(true);
      return;
    }

    try {
      const token = await getIdToken();
      const resp = await fetch('/api/feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          reportId: report.id,
          helpful: feedbackVote,
          message: feedbackMessage.trim() || undefined,
        }),
      });
      if (!resp.ok) {
        throw new Error('Could not submit feedback.');
      }
      setFeedbackSubmitted(true);
    } catch {
      setFeedbackError('Unable to save feedback right now. Please try again.');
    }
  };

  const handleCopyTestCode = async (idx: number, testName: string, fnId: string, scenario: string, expected: string) => {
    const fnName = fnId.split('::').pop() || 'targetFn';
    const snippet = `import test from 'node:test';
import assert from 'node:assert/strict';

test(${JSON.stringify(testName)}, async () => {
  // Scenario: ${scenario}
  // Expected: ${expected}
  // TODO: import ${fnName} from './${fnId.split('::')[0]}'
  assert.ok(true);
});`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedTestIdx(idx);
      setTimeout(() => setCopiedTestIdx(null), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview' },
    {
      key: 'graph',
      label: 'Blast-Radius Graph',
      count: result.fileGraph.nodes.length,
    },
    {
      key: 'security',
      label: 'Security & Dependencies',
      count: result.securityFindings.length,
    },
    {
      key: 'ai',
      label: 'AI Review',
      count: result.aiReview.findings.length,
    },
    {
      key: 'tests',
      label: 'Suggested Tests',
      count: result.aiReview.suggestedTests.length,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Demo / Partial Notices */}
      {result.isDemo && (
        <div className="mb-6 flex flex-col gap-3 rounded-lg border border-teal-500/35 bg-teal-950/25 px-4 py-3 text-xs text-teal-100 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 leading-relaxed">
            <strong className="font-semibold text-teal-300">Precomputed Demo Report</strong>
            <span className="mx-2 text-teal-500" aria-hidden="true">·</span>
            <span>
              Illustrative fixture (acme-commerce/checkout-engine #42). Paste any public GitHub PR on the home page for live AST &amp; OSV analysis.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="self-start rounded-md bg-teal-400 px-3.5 py-1.5 text-xs font-semibold text-[#061419] hover:bg-teal-300 transition-colors whitespace-nowrap shrink-0 sm:self-center"
          >
            Analyze a real PR
          </button>
        </div>
      )}

      {(report.status === 'partial' || result.readiness.provisional) && (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-amber-500/35 bg-amber-950/20 px-4 py-3 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong className="font-semibold text-amber-300">
              Partial Coverage — Provisional Score
            </strong>
            <ul className="mt-1 list-disc pl-4 space-y-0.5 text-amber-100/90">
              {result.readiness.provisionalReasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
              {result.coverage.omissionReasons.map((r, i) => (
                <li key={`om-${i}`}>{r}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Report Header */}
      <div className="flex flex-col gap-4 border-b border-[#1A2630] pb-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-[#8DA2B2]">
            <a
              href={result.pr.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-teal-300 hover:underline"
            >
              {result.pr.owner}/{result.pr.repo} #{result.pr.number}
              <ExternalLink className="h-3 w-3" />
            </a>
            <span aria-hidden="true">·</span>
            <span>
              {result.pr.baseRef} ← {result.pr.headRef}
            </span>
            <span aria-hidden="true">·</span>
            <span title={`Head commit ${result.pr.headSha}`}>
              SHA {result.pr.headSha.slice(0, 7)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Author @{result.pr.author}</span>
            {report.cached && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#9FB1BE]">Cached revision</span>
              </>
            )}
          </div>

          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#E6EDF3] sm:text-3xl">
            {result.pr.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#243644] bg-[#101A21] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-teal-400/70 transition-colors whitespace-nowrap"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-400" />
                Copied link
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#8DA2B2]" />
                Share report
              </>
            )}
          </button>

          {report.canDelete && (
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteReport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-950/20 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-950/40 transition-colors whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deleting ? 'Removing...' : 'Delete report'}
            </button>
          )}
        </div>
      </div>

      {/* Top KPI Strip (Single Elevation, Clean Hairline Dividers) */}
      <section
        aria-label="Key pull request metrics"
        className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#1D2B36] bg-[#1D2B36] lg:grid-cols-4"
      >
        <div className="bg-[#101A21] p-5">
          <div className="text-xs text-[#8DA2B2]">Merge Readiness Score</div>
          <div
            data-testid="readiness-score-value"
            className={`mt-1.5 font-mono text-3xl font-bold tabular-nums ${scoreColorClass(
              result.readiness.score
            )}`}
          >
            {result.readiness.score !== null ? `${result.readiness.score}/100` : 'N/A'}
          </div>
          <div className="mt-1 text-xs text-[#9FB1BE]">
            {result.readiness.interpretation}
            {result.readiness.cappedByCritical ? ' (Critical cap)' : ''}
          </div>
        </div>

        <div className="bg-[#101A21] p-5">
          <div className="text-xs text-[#8DA2B2]">Impacted Unchanged Files</div>
          <div className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-[#E6EDF3]">
            {result.metrics.impactedUnchangedFiles}
          </div>
          <div className="mt-1 text-xs text-[#9FB1BE] font-mono tabular-nums">
            {result.metrics.directImpactedFiles} direct · {result.metrics.indirectImpactedFiles} indirect
          </div>
        </div>

        <div className="bg-[#101A21] p-5">
          <div className="text-xs text-[#8DA2B2]">Changed Functions</div>
          <div className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-[#E6EDF3]">
            {result.changedFunctions.length}
          </div>
          <div className="mt-1 text-xs text-[#9FB1BE] font-mono tabular-nums">
            +{result.pr.additions} / −{result.pr.deletions} lines across {result.pr.changedFilesCount} files
          </div>
        </div>

        <div className="bg-[#101A21] p-5">
          <div className="text-xs text-[#8DA2B2]">Security &amp; Dependency Findings</div>
          <div className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-[#E6EDF3]">
            {result.securityFindings.length}
          </div>
          <div className="mt-1 text-xs text-[#9FB1BE]">
            {(() => {
              const osvCount = result.dependencyAudit.advisories.length;
              const staticCount = result.securityFindings.filter((f) => f.source === 'static').length;
              return `${osvCount} OSV ${osvCount === 1 ? 'advisory' : 'advisories'} · ${staticCount} static ${staticCount === 1 ? 'rule' : 'rules'}`;
            })()}
          </div>
        </div>
      </section>

      {/* Primary Report Tabs */}
      <div
        role="tablist"
        aria-label="Report sections"
        className="mt-6 flex items-center gap-1 overflow-x-auto border-b border-[#1A2630] pb-px"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`border-b-2 px-4 py-3 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'border-teal-400 text-teal-300'
                  : 'border-transparent text-[#8DA2B2] hover:text-[#E6EDF3]'
              }`}
            >
              {tab.label}
              {typeof tab.count === 'number' && (
                <span className="ml-2 font-mono text-xs tabular-nums text-[#7B90A0]">
                  ({tab.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {activeTab === 'overview' && (
          <div className="space-y-8">
            {/* Risk Breakdown + Scan Coverage */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5 lg:col-span-7">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                    Deterministic Readiness Score Breakdown
                  </h2>
                  <span className="font-mono text-xs text-[#7B90A0]">
                    Methodology {result.readiness.methodologyVersion}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#8DA2B2]">
                  Computed strictly from static security, blast-radius traversal, OSV dependency risk, and change complexity. Unverified AI suggestions are kept separate.
                </p>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                        <th className="py-2 pr-3 font-medium">Factor</th>
                        <th className="py-2 px-3 font-medium">Observed Input</th>
                        <th className="py-2 px-3 text-right font-medium">Weight</th>
                        <th className="py-2 px-3 text-right font-medium">Norm (0–1)</th>
                        <th className="py-2 pl-3 text-right font-medium">Risk Contrib</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#18242D] font-mono tabular-nums">
                      {(
                        [
                          ['Security (S)', result.readiness.breakdown.security],
                          ['Blast Radius (B)', result.readiness.breakdown.blastRadius],
                          ['Dependency Risk (D)', result.readiness.breakdown.dependencyRisk],
                          ['Change Complexity (C)', result.readiness.breakdown.complexity],
                        ] as const
                      ).map(([label, f]) => (
                        <tr key={label} className="hover:bg-[#132029]">
                          <td className="py-2.5 pr-3 font-sans font-medium text-[#D0DCE4]">
                            {label}
                          </td>
                          <td className="py-2.5 px-3 font-sans text-[#9FB1BE]">{f.detail}</td>
                          <td className="py-2.5 px-3 text-right text-[#9FB1BE]">
                            {Math.round(f.weight * 100)}%
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#E6EDF3]">
                            {f.value.toFixed(2)}
                          </td>
                          <td className="py-2.5 pl-3 text-right text-teal-300">
                            {f.weighted.toFixed(3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="mt-3 text-[11px] text-[#7B90A0]">
                  Formula: Readiness = round(100 × (1 − R)) where R = 0.35S + 0.30B + 0.20D + 0.15C. High-confidence critical findings cap the score at 39. This heuristic does not certify merge safety.
                </p>
              </div>

              <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5 lg:col-span-5">
                <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                  Scan Coverage &amp; Bounds
                </h2>
                <dl className="mt-4 space-y-2.5 text-xs">
                  <div className="flex justify-between gap-2 border-b border-[#18242D] pb-2">
                    <dt className="text-[#8DA2B2]">Analyzed repository files</dt>
                    <dd className="font-mono tabular-nums text-[#E6EDF3]">
                      {result.coverage.analyzedSourceFiles} / {result.coverage.limitsApplied.maxSourceFiles} max
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[#18242D] pb-2">
                    <dt className="text-[#8DA2B2]">PR changed files inspected</dt>
                    <dd className="font-mono tabular-nums text-[#E6EDF3]">
                      {result.coverage.analyzedChangedFiles} of {result.coverage.totalPrFiles}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[#18242D] pb-2">
                    <dt className="text-[#8DA2B2]">Repository snapshot</dt>
                    <dd className="font-mono text-[#E6EDF3]">
                      {result.coverage.snapshotAvailable ? 'Immutable archive' : 'Fallback changed-files'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[#18242D] pb-2">
                    <dt className="text-[#8DA2B2]">OSV dependency scan</dt>
                    <dd className="font-mono text-[#E6EDF3]">{result.dependencyAudit.status}</dd>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[#18242D] pb-2">
                    <dt className="text-[#8DA2B2]">Scoped AI review</dt>
                    <dd className="font-mono text-[#E6EDF3]">
                      {result.aiReview.status}
                      {result.aiReview.model ? ` (${result.aiReview.model})` : ''}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#8DA2B2]">Analysis runtime</dt>
                    <dd className="font-mono tabular-nums text-[#E6EDF3]">
                      {(result.metrics.analysisDurationMs / 1000).toFixed(2)}s
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Changed Functions Table */}
            <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                  Changed Functions ({result.changedFunctions.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('graph')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-300 hover:underline"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  Inspect in Blast-Radius Graph
                </button>
              </div>

              {result.changedFunctions.length === 0 ? (
                <p className="mt-3 text-xs text-[#8DA2B2]">
                  No JS/JSX/TS/TSX function boundary overlaps detected. Changes may be in top-level statements, configuration files, or unsupported languages.
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                        <th className="py-2 pr-3 font-medium">Qualified Symbol</th>
                        <th className="py-2 px-3 font-medium">Location</th>
                        <th className="py-2 px-3 font-medium">Change</th>
                        <th className="py-2 px-3 text-right font-medium">Diff Lines</th>
                        <th className="py-2 pl-3 text-right font-medium">Direct Callers</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#18242D]">
                      {result.changedFunctions.map((fn) => (
                        <tr key={fn.id} className="hover:bg-[#132029]">
                          <td className="py-2.5 pr-3 font-mono font-medium text-[#E6EDF3]">
                            <span>{fn.qualifiedName}</span>
                            {fn.exported && (
                              <>
                                <span className="mx-1.5 text-[#384C5C]" aria-hidden="true">·</span>
                                <span className="font-sans text-[11px] text-teal-300">
                                  exported
                                </span>
                              </>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[#9FB1BE]">
                            {fn.filePath}:{fn.startLine}–{fn.endLine}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-[#C3D1DC]">
                            {fn.changeType}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <span className="text-emerald-400">+{fn.addedLines}</span>{' '}
                            <span className="text-red-400">−{fn.deletedLines}</span>
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[#E6EDF3]">
                            {fn.directDependents}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Changed Files Table */}
            <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
              <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                Changed Files ({result.changedFiles.length})
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                      <th className="py-2 pr-3 font-medium">File Path</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">AST Support</th>
                      <th className="py-2 px-3 font-medium">Patch Source</th>
                      <th className="py-2 pl-3 text-right font-medium">Changes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#18242D]">
                    {result.changedFiles.map((f) => (
                      <tr key={f.filename} className="hover:bg-[#132029]">
                        <td className="py-2.5 pr-3 font-mono text-[#E6EDF3]">
                          {f.filename}
                          {f.previousFilename && (
                            <span className="ml-2 text-[#7B90A0]">
                              (from {f.previousFilename})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 capitalize text-[#9FB1BE]">{f.status}</td>
                        <td className="py-2.5 px-3 text-[#9FB1BE]">
                          {f.supported ? 'JS/TS AST' : 'Manifest / Other'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#7B90A0]">{f.patchSource}</td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums">
                          <span className="text-emerald-400">+{f.additions}</span>{' '}
                          <span className="text-red-400">−{f.deletions}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Developer Feedback Control */}
            <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
              <h2 className="font-display text-sm font-semibold text-[#E6EDF3]">
                Was this PR analysis helpful?
              </h2>
              {feedbackSubmitted ? (
                <p className="mt-2 text-xs text-teal-300">
                  Thank you — your feedback helps improve DiffPulse rule accuracy and context selection.
                </p>
              ) : (
                <form onSubmit={handleFeedbackSubmit} className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setFeedbackVote(true)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        feedbackVote === true
                          ? 'border-teal-400 bg-teal-500/15 text-teal-200'
                          : 'border-[#243644] bg-[#0B1217] text-[#9FB1BE] hover:text-[#E6EDF3]'
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                      Helpful
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedbackVote(false)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                        feedbackVote === false
                          ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                          : 'border-[#243644] bg-[#0B1217] text-[#9FB1BE] hover:text-[#E6EDF3]'
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      Needs work
                    </button>
                  </div>

                  {feedbackVote !== null && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={feedbackMessage}
                        onChange={(e) => setFeedbackMessage(e.target.value)}
                        placeholder="Optional note (e.g., false positive rule or missing edge)..."
                        aria-label="Optional feedback message"
                        className="flex-1 rounded-md border border-[#243644] bg-[#0B1217] px-3 py-2 text-xs text-[#E6EDF3] placeholder-[#657989] focus:border-teal-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-md bg-teal-500 px-4 py-2 text-xs font-semibold text-[#061419] hover:bg-teal-400 transition-colors whitespace-nowrap"
                      >
                        Submit feedback
                      </button>
                    </div>
                  )}
                  {feedbackError && <p className="text-xs text-red-300">{feedbackError}</p>}
                </form>
              )}
            </div>
          </div>
        )}

        {activeTab === 'graph' && (
          <BlastRadiusGraph
            fileGraph={result.fileGraph}
            functionGraph={result.functionGraph}
          />
        )}

        {activeTab === 'security' && (
          <div className="space-y-8">
            {/* Static + OSV Security Findings */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                    Introduced Security Findings ({filteredFindings.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8DA2B2]">
                    Deterministic rules compare old and new snapshots to highlight risks introduced in this PR. All credential patterns are redacted.
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Filter findings by severity"
                  className="inline-flex rounded-md border border-[#243644] bg-[#0B1217] p-0.5"
                >
                  {(['all', 'critical', 'high', 'medium', 'low'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                        severityFilter === sev
                          ? 'bg-[#192833] text-[#E6EDF3]'
                          : 'text-[#8DA2B2] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              {filteredFindings.length === 0 ? (
                <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-8 text-center">
                  <ShieldAlert className="mx-auto h-6 w-6 text-teal-400" />
                  <p className="mt-2 text-sm font-medium text-[#E6EDF3]">
                    No security findings match this filter.
                  </p>
                  <p className="mt-1 text-xs text-[#8DA2B2]">
                    Static analysis covers 12 targeted rules and does not replace full security review.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredFindings.map((finding) => (
                    <article
                      key={finding.id}
                      className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
                          {finding.title}
                        </h3>
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className={`font-semibold uppercase ${severityTextClass(finding.severity)}`}>
                            {finding.severity}
                          </span>
                          <span className="text-[#4B6172]" aria-hidden="true">·</span>
                          <span className="text-[#9FB1BE]">
                            Confidence: {finding.confidence}
                          </span>
                          <span className="text-[#4B6172]" aria-hidden="true">·</span>
                          <span className="text-[#8DA2B2]">{finding.ruleId}</span>
                        </div>
                      </div>

                      <div className="mt-1 font-mono text-xs text-teal-300">
                        {finding.filePath}:{finding.line}
                      </div>

                      <p className="mt-2.5 text-xs leading-relaxed text-[#C3D1DC]">
                        {finding.description}
                      </p>

                      <pre className="mt-3 overflow-x-auto rounded-md border border-[#1D2B36] bg-[#0B1217] px-3 py-2 font-mono text-xs text-[#D0DCE4]">
                        {finding.evidence}
                      </pre>

                      <p className="mt-3 text-xs text-[#9FB1BE]">
                        <strong className="text-[#E6EDF3]">Recommendation:</strong>{' '}
                        {finding.recommendation}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* OSV Dependency Audit Section */}
            <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D2B36] pb-3">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-teal-400" />
                  <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                    OSV Dependency Vulnerability Audit
                  </h2>
                </div>
                <span className="font-mono text-xs text-[#8DA2B2]">
                  Status: {result.dependencyAudit.status} · Checked {result.dependencyAudit.checkedPackages} resolved pkg(s)
                </span>
              </div>

              {result.dependencyAudit.warnings.length > 0 && (
                <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-200">
                  {result.dependencyAudit.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              {result.dependencyAudit.advisories.length > 0 ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                        <th className="py-2 pr-3 font-medium">Package</th>
                        <th className="py-2 px-3 font-medium">Advisory</th>
                        <th className="py-2 px-3 font-medium">Severity</th>
                        <th className="py-2 px-3 font-medium">Fixed Version</th>
                        <th className="py-2 pl-3 font-medium">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#18242D]">
                      {result.dependencyAudit.advisories.map((adv) => (
                        <tr key={`${adv.packageName}-${adv.id}`} className="hover:bg-[#132029]">
                          <td className="py-2.5 pr-3 font-mono text-[#E6EDF3]">
                            {adv.packageName}@{adv.version}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {adv.referenceUrl ? (
                              <a
                                href={adv.referenceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-300 hover:underline"
                              >
                                {adv.id}
                              </a>
                            ) : (
                              adv.id
                            )}
                          </td>
                          <td className={`py-2.5 px-3 font-mono uppercase font-semibold ${severityTextClass(adv.severity)}`}>
                            {adv.severity}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-300">
                            {adv.fixedVersion ?? 'Review advisory'}
                          </td>
                          <td className="py-2.5 pl-3 text-[#C3D1DC]">{adv.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-xs text-[#8DA2B2]">
                  No known OSV advisories matched the resolved npm dependency changes in this PR.
                </p>
              )}

              {/* Newly Added Packages (Explicitly Separated from Vulnerabilities) */}
              {result.dependencyAudit.newPackages.length > 0 && (
                <div className="mt-5 border-t border-[#1D2B36] pt-4">
                  <h3 className="text-xs font-semibold text-[#C3D1DC]">
                    Newly Added Packages ({result.dependencyAudit.newPackages.length})
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#7B90A0]">
                    Informational notice only — a newly introduced package is not automatically malicious.
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-[#D0DCE4]">
                    {result.dependencyAudit.newPackages.map((pkg) => (
                      <li key={`${pkg.packageName}-${pkg.newVersion}`}>
                        {pkg.packageName}@{pkg.newVersion} ({pkg.isDirect ? 'direct' : 'transitive'})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Unresolved Version Ranges */}
              {result.dependencyAudit.unresolvedRanges.length > 0 && (
                <div className="mt-5 border-t border-[#1D2B36] pt-4">
                  <h3 className="text-xs font-semibold text-amber-300">
                    Unresolved Version Ranges ({result.dependencyAudit.unresolvedRanges.length})
                  </h3>
                  <ul className="mt-2 space-y-1 font-mono text-xs text-amber-200/90">
                    {result.dependencyAudit.unresolvedRanges.map((pkg) => (
                      <li key={pkg.packageName}>
                        {pkg.packageName}: {pkg.newVersion} (no resolved lockfile entry)
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'ai' && (
          <div className="space-y-6">
            {/* Status & Token Telemetry */}
            <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-teal-400" />
                  <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                    Scoped Gemini Logic Review
                  </h2>
                </div>
                <span className="font-mono text-xs text-[#8DA2B2]">
                  {result.aiReview.model ? `Model: ${result.aiReview.model}` : 'Static-only mode'}
                </span>
              </div>
              <p className="mt-2 text-xs text-[#9FB1BE]">{result.aiReview.message}</p>

              <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#1D2B36] pt-4 font-mono text-xs tabular-nums sm:grid-cols-4">
                <div>
                  <div className="font-sans text-[11px] text-[#7B90A0]">Raw Diff Est. Tokens</div>
                  <div className="mt-1 text-base font-semibold text-[#E6EDF3]">
                    {result.aiReview.tokenTelemetry.estimatedRawDiffTokens.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#7B90A0]">Scoped AST Est. Tokens</div>
                  <div className="mt-1 text-base font-semibold text-teal-300">
                    {result.aiReview.tokenTelemetry.estimatedScopedTokens.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#7B90A0]">Actual Model Input</div>
                  <div className="mt-1 text-base font-semibold text-[#E6EDF3]">
                    {result.aiReview.tokenTelemetry.actualInputTokens !== null
                      ? result.aiReview.tokenTelemetry.actualInputTokens.toLocaleString()
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#7B90A0]">Context Reduction</div>
                  <div className="mt-1 text-base font-semibold text-emerald-400">
                    {result.aiReview.tokenTelemetry.reductionPercent !== null
                      ? `${result.aiReview.tokenTelemetry.reductionPercent}%`
                      : '—'}
                  </div>
                </div>
              </div>
            </div>

            {result.aiReview.summary && (
              <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5">
                <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
                  Executive Review Summary (Advisory)
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#C3D1DC]">
                  {result.aiReview.summary}
                </p>
              </div>
            )}

            {result.aiReview.findings.length > 0 ? (
              <div className="space-y-3">
                {result.aiReview.findings.map((finding, idx) => (
                  <article
                    key={`${finding.functionId}-${finding.line}-${idx}`}
                    className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
                        {finding.title}
                      </h3>
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <span className={`uppercase font-semibold ${severityTextClass(finding.severity)}`}>
                          {finding.severity}
                        </span>
                        <span className="text-[#4B6172]" aria-hidden="true">·</span>
                        <span className="text-[#9FB1BE]">Confidence: {finding.confidence}</span>
                        <span className="text-[#4B6172]" aria-hidden="true">·</span>
                        <span className={finding.verifiedAgainstContext ? 'text-teal-300' : 'text-amber-300'}>
                          {finding.verifiedAgainstContext ? 'Location verified' : 'Unverified line'}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 font-mono text-xs text-teal-300">
                      {finding.filePath}:{finding.line} ({finding.functionId.split('::').pop()})
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-[#C3D1DC]">
                      {finding.explanation}
                    </p>
                    <p className="mt-3 text-xs text-[#9FB1BE]">
                      <strong className="text-[#E6EDF3]">Suggested fix:</strong>{' '}
                      {finding.recommendation}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-6 text-xs text-[#8DA2B2]">
                {result.aiReview.status === 'completed'
                  ? 'Gemini found no high-signal logic regressions in the reviewed functions.'
                  : 'AI logic findings are not present for this report. Deterministic static results remain available across all other tabs.'}
              </div>
            )}
          </div>
        )}

        {activeTab === 'tests' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-teal-400" />
              <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
                Recommended Edge-Case Unit Tests ({result.aiReview.suggestedTests.length})
              </h2>
            </div>

            {result.aiReview.suggestedTests.length === 0 ? (
              <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-8 text-center text-xs text-[#8DA2B2]">
                Enable optional scoped Gemini AI review when submitting a PR to generate targeted unit test scenarios for changed functions.
              </div>
            ) : (
              <div className="space-y-3">
                {result.aiReview.suggestedTests.map((t, idx) => (
                  <article
                    key={`${t.functionId}-${idx}`}
                    className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
                          {t.testName}
                        </h3>
                        <p className="mt-0.5 font-mono text-xs text-teal-300">{t.functionId}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyTestCode(
                            idx,
                            t.testName,
                            t.functionId,
                            t.scenario,
                            t.expectedResult
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#243644] bg-[#0B1217] px-3 py-1.5 text-xs font-medium text-[#D0DCE4] hover:border-teal-400/70"
                      >
                        {copiedTestIdx === idx ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-teal-400" />
                            Copied stub
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-[#8DA2B2]" />
                            Copy test stub
                          </>
                        )}
                      </button>
                    </div>
                    <dl className="mt-3 grid grid-cols-1 gap-3 border-t border-[#18242D] pt-3 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="font-semibold text-[#9FB1BE]">Scenario</dt>
                        <dd className="mt-1 text-[#C3D1DC]">{t.scenario}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#9FB1BE]">Expected Outcome</dt>
                        <dd className="mt-1 text-[#C3D1DC]">{t.expectedResult}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
