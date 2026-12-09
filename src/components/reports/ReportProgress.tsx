import { Check, Loader2, AlertCircle, ArrowLeft } from 'lucide-react';
import type { ReportStatus, WorkflowStage } from '../../types/report.ts';
import { navigate } from '../../lib/router.ts';

interface ReportProgressProps {
  owner: string;
  repo: string;
  prNumber: number;
  prTitle: string | null;
  status: ReportStatus;
  stage: WorkflowStage | null;
  progress: number;
  aiEnabled: boolean;
  errorCode: string | null;
  errorMessage: string | null;
}

const STAGES: Array<{ id: WorkflowStage; label: string; description: string }> = [
  {
    id: 'fetching_pr',
    label: 'Fetch pull request metadata & changed files',
    description: 'Resolving immutable base, merge-base, and head commit SHAs from GitHub.',
  },
  {
    id: 'fetching_snapshots',
    label: 'Download bounded immutable snapshots',
    description: 'Extracting supported JS/JSX/TS/TSX source files and npm manifests within size limits.',
  },
  {
    id: 'ast_extraction',
    label: 'Extract AST symbols & changed functions',
    description: 'Mapping unified diff hunks onto function, class method, and export line boundaries.',
  },
  {
    id: 'building_dependency_graph',
    label: 'Build reverse graphs & run multi-source BFS',
    description: 'Tracing direct and transitive downstream dependents and computing hub scores.',
  },
  {
    id: 'security_scan',
    label: 'Run deterministic security rules (SEC-001 to SEC-011)',
    description: 'Checking newly introduced changes for secrets, injection sinks, and unsafe patterns.',
  },
  {
    id: 'dependency_audit',
    label: 'Audit npm dependencies via OSV.dev',
    description: 'Comparing lockfile resolutions and querying known vulnerability advisories.',
  },
  {
    id: 'ai_review',
    label: 'Run optional scoped Gemini logic review',
    description: 'Reviewing top changed functions and immediate call context within token budget.',
  },
  {
    id: 'calculating_score',
    label: 'Compute deterministic Merge Readiness Score',
    description: 'Aggregating security, blast radius, dependency risk, and change complexity.',
  },
];

export function ReportProgress({
  owner,
  repo,
  prNumber,
  prTitle,
  status,
  stage,
  aiEnabled,
  errorCode,
  errorMessage,
}: ReportProgressProps) {
  const activeIndex = stage ? STAGES.findIndex((s) => s.id === stage) : -1;

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="mb-6">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8DA2B2] hover:text-[#E6EDF3]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to analyzer
        </button>
      </div>

      <div className="rounded-xl border border-[#1D2B36] bg-[#101A21] p-6 sm:p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1D2B36] pb-5">
          <div>
            <p className="font-mono text-xs text-teal-300">
              {owner}/{repo} #{prNumber}
            </p>
            <h1 className="mt-1 font-display text-xl font-bold text-[#E6EDF3]">
              {prTitle || 'Analyzing pull request'}
            </h1>
          </div>
          <span className="font-mono text-xs text-[#9FB1BE]">
            Status: <strong className="text-[#E6EDF3]">{status}</strong>
          </span>
        </div>

        {status === 'failed' ? (
          <div className="mt-6 rounded-lg border border-red-500/40 bg-red-950/25 p-5">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div>
                <h2 className="font-display text-sm font-semibold text-red-200">
                  Analysis could not be completed ({errorCode || 'ERROR'})
                </h2>
                <p className="mt-1 text-sm text-red-200/90">
                  {errorMessage || 'An unexpected failure occurred during analysis.'}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-[#061419] hover:bg-teal-400 transition-colors"
                  >
                    Analyze another PR
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/demo')}
                    className="rounded-lg border border-[#2A3D4C] bg-[#14222B] px-4 py-2 text-xs font-medium text-[#E6EDF3] hover:border-teal-500/60"
                  >
                    Inspect Demo Report
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <p className="text-xs text-[#8DA2B2]">
              Stages reflect real backend workflow checkpoints. Polling updates automatically every 2 seconds until completion.
            </p>

            <ol className="mt-5 space-y-3">
              {STAGES.map((item, idx) => {
                const skippedAi = item.id === 'ai_review' && !aiEnabled;
                const isDone = activeIndex > idx || stage === 'completed';
                const isCurrent = activeIndex === idx;

                return (
                  <li
                    key={item.id}
                    className={`flex items-start gap-3.5 rounded-lg border px-4 py-3 transition-colors ${
                      isCurrent
                        ? 'border-teal-500/60 bg-[#13232D]'
                        : isDone
                          ? 'border-[#1B2A34] bg-[#0D161C]'
                          : 'border-[#16222B] bg-[#0B1217]/60 opacity-75'
                    }`}
                  >
                    <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                      {isDone ? (
                        <Check className="h-4 w-4 text-teal-400" />
                      ) : isCurrent ? (
                        <Loader2 className="h-4 w-4 animate-spin text-teal-400" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-[#314554]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-[#E6EDF3]">{item.label}</span>
                        <span className="font-mono text-[11px] text-[#7B90A0]">
                          {skippedAi
                            ? 'Skipped (opt-out)'
                            : isDone
                              ? 'Done'
                              : isCurrent
                                ? 'In progress'
                                : 'Pending'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#8DA2B2]">{item.description}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
