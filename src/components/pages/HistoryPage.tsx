import { useEffect, useState } from 'react';
import { Trash2, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { navigate } from '../../lib/router.ts';

interface SavedReportItem {
  id: string;
  owner: string;
  repo: string;
  prNumber: number;
  prTitle: string | null;
  status: string;
  readinessScore: number | null;
  aiEnabled: boolean;
  createdAt: string;
}

export function HistoryPage() {
  const { user, loading: authLoading, signInWithGoogle, getIdToken } = useAuth();
  const [reports, setReports] = useState<SavedReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const token = await getIdToken();
        const resp = await fetch('/api/me/reports', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await resp.json();
        if (!cancelled) {
          if (!resp.ok) {
            setError(data?.error?.message || 'Could not load your saved reports.');
          } else {
            setReports(Array.isArray(data.reports) ? data.reports : []);
          }
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError('Network error loading saved reports.');
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, getIdToken]);

  const handleDelete = async (id: string) => {
    const token = await getIdToken();
    const resp = await fetch(`/api/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (resp.ok) {
      setReports((prev) => prev.filter((r) => r.id !== id));
    }
  };

  if (authLoading || loading) {
    return (
      <main className="mx-auto flex max-w-4xl items-center justify-center px-4 py-24">
        <Loader2 className="h-6 w-6 animate-spin text-teal-400" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-20 text-center">
        <div className="rounded-xl border border-[#1D2B36] bg-[#101A21] p-8">
          <h1 className="font-display text-2xl font-bold text-[#E6EDF3]">
            Sign in to view your saved reports
          </h1>
          <p className="mt-2 text-sm text-[#9FB1BE]">
            Public PR analysis requires no account. Sign in with Google to track reports you submit and manage instant takedowns.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="mt-5 rounded-lg bg-teal-400 px-5 py-2.5 text-xs font-semibold text-[#061419] hover:bg-teal-300"
          >
            Sign in with Google
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 space-y-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#1A2630] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#E6EDF3]">
            My Saved Reports
          </h1>
          <p className="mt-1 text-xs text-[#8DA2B2]">
            Signed in as {user.email}. You can reopen cached reports or remove any report you initiated.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="rounded-lg bg-teal-400 px-4 py-2 text-xs font-semibold text-[#061419] hover:bg-teal-300"
        >
          Analyze new PR
        </button>
      </header>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/20 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {reports.length === 0 ? (
        <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-10 text-center">
          <p className="text-sm font-medium text-[#D0DCE4]">
            You have not submitted any pull requests while signed in yet.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-4 rounded-lg border border-[#243644] px-4 py-2 text-xs font-medium text-teal-300 hover:border-teal-400"
          >
            Analyze your first PR
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#1D2B36] bg-[#101A21]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                <th className="px-4 py-3 font-medium">Repository &amp; PR</th>
                <th className="px-4 py-3 font-medium">Title</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Score</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#18242D]">
              {reports.map((r) => (
                <tr key={r.id} className="hover:bg-[#132029]">
                  <td className="px-4 py-3 font-mono text-teal-300 whitespace-nowrap">
                    {r.owner}/{r.repo} #{r.prNumber}
                  </td>
                  <td className="px-4 py-3 text-[#D0DCE4] max-w-sm truncate">
                    {r.prTitle || 'Pull Request'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[#9FB1BE]">{r.status}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#E6EDF3]">
                    {r.readinessScore !== null ? `${r.readinessScore}/100` : '—'}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                    <button
                      type="button"
                      onClick={() => navigate(`/report/${r.id}`)}
                      className="font-medium text-teal-300 hover:underline"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete report ${r.owner}/${r.repo} #${r.prNumber}`}
                      onClick={() => void handleDelete(r.id)}
                      className="inline-flex items-center gap-1 text-red-300 hover:text-red-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
