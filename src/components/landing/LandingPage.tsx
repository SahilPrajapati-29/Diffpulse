import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, AlertCircle } from 'lucide-react';
import { navigate } from '../../lib/router.ts';
import { useAuth } from '../../context/AuthContext.tsx';

interface RecentReportSummary {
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

const PR_URL_CLIENT_RE =
  /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}\/pull\/[1-9][0-9]{0,7}(?:\/(?:files|commits|checks))?\/?$/;

export function LandingPage() {
  const { getIdToken } = useAuth();
  const [prUrl, setPrUrl] = useState('');
  const [enableAI, setEnableAI] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [recentReports, setRecentReports] = useState<RecentReportSummary[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/reports/recent')
      .then((r) => (r.ok ? r.json() : { reports: [] }))
      .then((data) => {
        if (active) {
          setRecentReports(Array.isArray(data.reports) ? data.reports : []);
          setLoadingRecent(false);
        }
      })
      .catch(() => {
        if (active) setLoadingRecent(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = prUrl.trim();
    if (!trimmed) {
      setFormError('Paste a public GitHub Pull Request URL to analyze.');
      return;
    }
    if (!PR_URL_CLIENT_RE.test(trimmed)) {
      setFormError(
        'Enter a valid public GitHub Pull Request URL matching https://github.com/owner/repo/pull/123.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ prUrl: trimmed, enableAI }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setFormError(data?.error?.message || 'Unable to start PR analysis.');
        setSubmitting(false);
        return;
      }
      navigate(`/report/${data.reportId}`);
    } catch {
      setFormError('Network error while connecting to the analysis API.');
      setSubmitting(false);
    }
  };

  return (
    <main>
      {/* Hero Section */}
      <section className="mx-auto max-w-5xl px-4 pt-14 pb-16 sm:px-6 lg:px-8 lg:pt-20">
        <div className="text-center">
          <h1
            className="mx-auto max-w-3xl font-display text-4xl font-extrabold tracking-tight text-[#E6EDF3] sm:text-5xl lg:text-[3.35rem] leading-[1.1]"
            style={{ textWrap: 'balance' }}
          >
            Know the impact before you merge.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-[#9FB1BE] sm:text-lg">
            Visualize downstream dependencies, detect newly introduced security risks, audit npm packages, and run scoped AI logic reviews on public GitHub pull requests.
          </p>
        </div>

        {/* Primary PR Submission Form */}
        <form onSubmit={handleSubmit} noValidate className="mx-auto mt-9 max-w-3xl">
          <label htmlFor="pr-url-input" className="sr-only">
            Public GitHub Pull Request URL
          </label>
          <div className="flex flex-col gap-2.5 rounded-xl border border-[#233442] bg-[#101A21] p-2 sm:flex-row sm:items-center focus-within:border-teal-400/80 transition-colors">
            <input
              id="pr-url-input"
              type="url"
              value={prUrl}
              onChange={(e) => {
                setPrUrl(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="https://github.com/owner/repo/pull/42"
              autoComplete="off"
              spellCheck={false}
              className="flex-1 bg-transparent px-3.5 py-2.5 font-mono text-sm text-[#E6EDF3] placeholder-[#607585] focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-400 px-6 py-2.5 text-sm font-semibold text-[#061419] hover:bg-teal-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Starting...
                </>
              ) : (
                <>
                  Analyze PR
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#9FB1BE]">
              <input
                type="checkbox"
                checked={enableAI}
                onChange={(e) => setEnableAI(e.target.checked)}
                className="h-4 w-4 rounded border-[#2E4352] bg-[#0B1217] accent-teal-400 shrink-0"
              />
              <span>Include scoped Gemini AI review (public code only)</span>
            </label>

            <div className="text-xs text-[#7B90A0] sm:text-right">
              No account required · Public JS/TS repos · Bounded analysis
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-950/25 px-3.5 py-2.5 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Secondary Quick Actions */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-sm">
            <button
              type="button"
              onClick={() => navigate('/demo')}
              className="rounded-lg border border-[#243644] bg-[#101A21] px-4 py-2 text-xs font-semibold text-teal-300 hover:border-teal-400/70 transition-colors whitespace-nowrap"
            >
              Try Demo Report
            </button>
            <button
              type="button"
              onClick={() => navigate('/install')}
              className="rounded-lg border border-[#1E2E3A] px-4 py-2 text-xs font-medium text-[#C3D1DC] hover:border-[#324B5E] hover:text-[#E6EDF3] transition-colors whitespace-nowrap"
            >
              Install GitHub App
            </button>
            <button
              type="button"
              onClick={() => navigate('/docs')}
              className="text-xs font-medium text-[#8DA2B2] hover:text-[#E6EDF3] underline-offset-4 hover:underline whitespace-nowrap"
            >
              Read scoring &amp; BFS methodology
            </button>
          </div>
        </form>

        {/* Illustrative Interface Preview Card (Matches Page 4 of Blueprint) */}
        <div className="mt-14 rounded-xl border border-[#1D2B36] bg-[#0F1820] p-5 sm:p-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1A2630] pb-4">
            <div className="font-mono text-xs text-[#9FB1BE]">
              Illustrative Demo Preview · acme-commerce/checkout-engine #42
            </div>
            <button
              type="button"
              onClick={() => navigate('/demo')}
              className="text-xs font-medium text-teal-300 hover:underline whitespace-nowrap"
            >
              Open full interactive report →
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-[#1B2934] bg-[#13202A] p-4">
              <div className="font-mono text-2xl font-bold tabular-nums text-amber-300">
                72/100
              </div>
              <div className="mt-1 text-xs text-[#8DA2B2]">Merge readiness score</div>
            </div>
            <div className="rounded-lg border border-[#1B2934] bg-[#13202A] p-4">
              <div className="font-mono text-2xl font-bold tabular-nums text-[#E6EDF3]">
                6
              </div>
              <div className="mt-1 text-xs text-[#8DA2B2]">Impacted unchanged files</div>
            </div>
            <div className="rounded-lg border border-[#1B2934] bg-[#13202A] p-4">
              <div className="font-mono text-2xl font-bold tabular-nums text-[#E6EDF3]">
                3
              </div>
              <div className="mt-1 text-xs text-[#8DA2B2]">Security &amp; OSV findings</div>
            </div>
          </div>

          {/* Clean SVG Reverse Dependency DAG Preview */}
          <div className="mt-5 rounded-lg border border-[#1B2934] bg-[#0B1217] p-4 sm:p-6">
            <svg
              viewBox="0 0 680 260"
              role="img"
              aria-label="Example reverse dependency blast-radius diagram from discount.ts to cart.ts, pricing.ts, checkout.ts, cart.test.ts, order.ts, and api.ts"
              className="mx-auto h-auto w-full max-w-2xl"
            >
              <defs>
                <marker
                  id="dp-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#4E687B" />
                </marker>
              </defs>

              {/* Edges */}
              <g stroke="#4E687B" strokeWidth="1.6" fill="none" markerEnd="url(#dp-arrow)">
                <path d="M 320 56 L 245 94" />
                <path d="M 360 56 L 435 94" />
                <path d="M 210 134 L 135 166" />
                <path d="M 240 134 L 315 166" />
                <path d="M 455 134 L 525 166" />
                <path d="M 145 204 L 305 224" />
                <path d="M 520 204 L 375 224" />
              </g>

              {/* Root Changed Node */}
              <g transform="translate(275, 14)">
                <rect width="130" height="42" rx="8" fill="#2A161A" stroke="#F87171" strokeWidth="1.4" />
                <text x="65" y="18" textAnchor="middle" fill="#FCA5A5" fontSize="10" fontFamily="JetBrains Mono, monospace">
                  CHANGED · D0
                </text>
                <text x="65" y="33" textAnchor="middle" fill="#F8FAFC" fontSize="12" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                  discount.ts
                </text>
              </g>

              {/* Depth 1 Direct Nodes */}
              <g transform="translate(175, 96)">
                <rect width="120" height="38" rx="8" fill="#231D12" stroke="#FBBF24" strokeWidth="1.3" />
                <text x="60" y="24" textAnchor="middle" fill="#FDE68A" fontSize="12" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                  cart.ts
                </text>
              </g>
              <g transform="translate(395, 96)">
                <rect width="120" height="38" rx="8" fill="#231D12" stroke="#FBBF24" strokeWidth="1.3" />
                <text x="60" y="24" textAnchor="middle" fill="#FDE68A" fontSize="12" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                  pricing.ts
                </text>
              </g>

              {/* Depth 2 Indirect Nodes */}
              <g transform="translate(65, 168)">
                <rect width="124" height="36" rx="8" fill="#10202C" stroke="#38BDF8" strokeWidth="1.2" />
                <text x="62" y="22" textAnchor="middle" fill="#BAE6FD" fontSize="12" fontFamily="JetBrains Mono, monospace">
                  checkout.ts
                </text>
              </g>
              <g transform="translate(278, 168)">
                <rect width="124" height="36" rx="8" fill="#10202C" stroke="#38BDF8" strokeWidth="1.2" />
                <text x="62" y="22" textAnchor="middle" fill="#BAE6FD" fontSize="12" fontFamily="JetBrains Mono, monospace">
                  cart.test.ts
                </text>
              </g>
              <g transform="translate(475, 168)">
                <rect width="120" height="36" rx="8" fill="#10202C" stroke="#38BDF8" strokeWidth="1.2" />
                <text x="60" y="22" textAnchor="middle" fill="#BAE6FD" fontSize="12" fontFamily="JetBrains Mono, monospace">
                  order.ts
                </text>
              </g>

              {/* Depth 3 Indirect Node */}
              <g transform="translate(285, 222)">
                <rect width="110" height="34" rx="8" fill="#10202C" stroke="#38BDF8" strokeWidth="1.2" />
                <text x="55" y="21" textAnchor="middle" fill="#BAE6FD" fontSize="12" fontFamily="JetBrains Mono, monospace">
                  api.ts
                </text>
              </g>
            </svg>
          </div>

          <div className="mt-4 space-y-1.5 font-mono text-xs text-[#C3D1DC]">
            <div>
              <span className="font-semibold text-orange-300">HIGH</span>
              <span className="mx-2 text-[#4B6172]">·</span>
              <span>SEC-006 Potential SQL query interpolation in src/pricing/discount.ts:64</span>
            </div>
            <div>
              <span className="font-semibold text-amber-300">MEDIUM</span>
              <span className="mx-2 text-[#4B6172]">·</span>
              <span>Missing null-value guard on coupon.maxCapAmount (Scoped AI review)</span>
            </div>
            <div>
              <span className="font-semibold text-sky-300">TEST</span>
              <span className="mx-2 text-[#4B6172]">·</span>
              <span>Add expired-session rejection unit test for validatePromoSession</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Stage Pipeline Architecture Section */}
      <section className="border-t border-[#1A2630] bg-[#0D151B]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#E6EDF3]">
              Static analysis first. Optional AI second.
            </h2>
            <p className="mt-2 text-sm text-[#9FB1BE]">
              DiffPulse combines compiler AST extraction, reverse graph traversal, deterministic security scanning, and bounded AI logic review so every report stays fast and reproducible even without AI.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                num: '01',
                title: 'AST Symbol Extraction',
                body: 'Parses JS, JSX, TS, and TSX snapshots without executing repository code. Maps diff hunks onto exact function, class method, and export boundaries.',
              },
              {
                num: '02',
                title: 'Multi-Source BFS Graph',
                body: 'Reverses file import and function call adjacency lists to compute minimum impact depth, cycle-safe reachability, and top-10% shared hub modules.',
              },
              {
                num: '03',
                title: '12 Security Rules & OSV',
                body: 'Diffs old vs. new snapshots to isolate newly introduced secrets, SQL/shell sinks, weak hashes, and known npm advisories from OSV.dev with strict redaction.',
              },
              {
                num: '04',
                title: 'Scoped Gemini Review',
                body: 'Ranks up to 10 high-impact changed functions and sends only their immediate callers, callees, and redacted findings under a strict token budget.',
              },
            ].map((item) => (
              <div
                key={item.num}
                className="rounded-lg border border-[#1C2A35] bg-[#101A21] p-5"
              >
                <div className="font-mono text-xs font-semibold text-teal-400">
                  {item.num}
                </div>
                <h3 className="mt-2 font-display text-base font-semibold text-[#E6EDF3]">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#9FB1BE]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Recent Public Reports Section (Live PostgreSQL Data) */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
              Recent Public Analyses
            </h2>
            <p className="mt-1 text-xs text-[#8DA2B2]">
              Commit-aware cached reports stored for 30 days. Re-submitting the same PR revision reuses its cached analysis.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/demo')}
            className="text-xs font-medium text-teal-300 hover:underline"
          >
            Explore precomputed demo
          </button>
        </div>

        <div className="mt-5 overflow-hidden rounded-lg border border-[#1D2B36] bg-[#101A21]">
          {loadingRecent ? (
            <div className="p-6 text-xs text-[#7B90A0]">Loading recent reports...</div>
          ) : recentReports.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-[#C3D1DC]">
                No live pull requests have been analyzed yet.
              </p>
              <p className="mt-1 text-xs text-[#8DA2B2]">
                Paste any public GitHub PR URL above or inspect the precomputed interactive demo report.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                    <th className="px-4 py-3 font-medium">Pull Request</th>
                    <th className="px-4 py-3 font-medium">Title</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Readiness</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18242D]">
                  {recentReports.map((r) => (
                    <tr key={r.id} className="hover:bg-[#132029]">
                      <td className="px-4 py-3 font-mono text-teal-300 whitespace-nowrap">
                        {r.owner}/{r.repo} #{r.prNumber}
                      </td>
                      <td className="px-4 py-3 text-[#D0DCE4] max-w-md truncate">
                        {r.prTitle || 'Pull Request'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#9FB1BE]">{r.status}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#E6EDF3]">
                        {r.readinessScore !== null ? `${r.readinessScore}/100` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => navigate(`/report/${r.id}`)}
                          className="font-medium text-teal-300 hover:underline whitespace-nowrap"
                        >
                          Open report
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
