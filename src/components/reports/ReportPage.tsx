import { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
import type { ReportRecordResponse, ReportStatus, WorkflowStage } from '../../types/report.ts';
import { ReportDashboard } from './ReportDashboard.tsx';
import { ReportProgress } from './ReportProgress.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { navigate } from '../../lib/router.ts';

interface ReportPageProps {
  reportId: string;
}

export function ReportPage({ reportId }: ReportPageProps) {
  const { getIdToken } = useAuth();
  const [report, setReport] = useState<ReportRecordResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let pollIntervalMs = 2000;

    async function fetchFullReport() {
      try {
        const token = await getIdToken();
        const endpoint =
          reportId === 'demo' ? '/api/demo' : `/api/reports/${encodeURIComponent(reportId)}`;
        const resp = await fetch(endpoint, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await resp.json();
        if (cancelled) return;

        if (!resp.ok) {
          setError(data?.error?.message || 'Report could not be loaded.');
          setLoading(false);
          return;
        }

        const record = data as ReportRecordResponse;
        setReport(record);
        setLoading(false);

        if (record.status === 'queued' || record.status === 'running') {
          scheduleStatusPoll();
        }
      } catch {
        if (!cancelled) {
          setError('Network error while loading report.');
          setLoading(false);
        }
      }
    }

    function scheduleStatusPoll() {
      if (cancelled) return;
      pollTimerRef.current = window.setTimeout(async () => {
        try {
          const resp = await fetch(`/api/reports/${encodeURIComponent(reportId)}/status`);
          if (!resp.ok || cancelled) return;
          const statusData = (await resp.json()) as {
            status: ReportStatus;
            stage: WorkflowStage | null;
            progress: number;
            errorCode?: string | null;
            errorMessage?: string | null;
          };

          if (statusData.status === 'completed' || statusData.status === 'partial') {
            await fetchFullReport();
            return;
          }

          setReport((prev) =>
            prev
              ? {
                  ...prev,
                  status: statusData.status,
                  currentStage: statusData.stage,
                  progress: statusData.progress,
                  errorCode: statusData.errorCode ?? null,
                  errorMessage: statusData.errorMessage ?? null,
                }
              : prev
          );

          if (statusData.status === 'queued' || statusData.status === 'running') {
            pollIntervalMs = Math.min(5000, Math.round(pollIntervalMs * 1.15));
            scheduleStatusPoll();
          }
        } catch {
          if (!cancelled) {
            pollIntervalMs = Math.min(6000, pollIntervalMs + 1000);
            scheduleStatusPoll();
          }
        }
      }, pollIntervalMs);
    }

    setLoading(true);
    setError(null);
    void fetchFullReport();

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, [reportId, getIdToken]);

  if (loading) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center px-4 py-24 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-teal-400" />
        <p className="mt-3 text-sm text-[#9FB1BE]">Loading pull request report...</p>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20">
        <div className="rounded-xl border border-red-500/35 bg-[#101A21] p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            <div>
              <h1 className="font-display text-base font-semibold text-[#E6EDF3]">
                Report Unavailable
              </h1>
              <p className="mt-1 text-sm text-[#9FB1BE]">
                {error || 'We could not find a report with that identifier.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="rounded-lg bg-teal-500 px-4 py-2 text-xs font-semibold text-[#061419] hover:bg-teal-400"
                >
                  Analyze a PR
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/demo')}
                  className="rounded-lg border border-[#243644] px-4 py-2 text-xs font-medium text-[#E6EDF3] hover:border-teal-400/60"
                >
                  View Demo Report
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (
    (report.status === 'completed' || report.status === 'partial') &&
    report.result
  ) {
    return <ReportDashboard report={report} />;
  }

  return (
    <ReportProgress
      owner={report.owner}
      repo={report.repo}
      prNumber={report.prNumber}
      prTitle={report.prTitle}
      status={report.status}
      stage={report.currentStage}
      progress={report.progress}
      aiEnabled={report.aiEnabled}
      errorCode={report.errorCode}
      errorMessage={report.errorMessage}
    />
  );
}
