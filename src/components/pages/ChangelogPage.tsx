export function ChangelogPage() {
  const releases = [
    {
      version: 'v1.2.0',
      date: 'December 2026',
      title: 'Reliability, Benchmarks & Saved Report History',
      items: [
        'Added unit test suite verifying SSRF URL parsing, AST symbol extraction, multi-source BFS cycle termination, secret redaction, OSV parsing, readiness scoring, and HMAC-SHA256 verification.',
        'Added Google Sign-In saved report history and owner-verified report deletion/takedown.',
        'Added interactive HMAC-SHA256 webhook signature verifier on the GitHub App installation page.',
      ],
    },
    {
      version: 'v1.1.0',
      date: 'December 2026',
      title: 'Scoped Gemini AI Logic Review & GitHub App Webhooks',
      items: [
        'Added AST-driven function ranking and token-bounded context selection (max 10 changed functions) with raw-vs-scoped token telemetry.',
        'Added structured JSON output validation with Zod, context location verification, and graceful fallback when AI is unavailable.',
        'Added signed GitHub App webhook handler (/api/webhook/github) with delivery deduplication and idempotent PR comment formatting.',
      ],
    },
    {
      version: 'v1.0.0',
      date: 'December 2026',
      title: 'Public Static Analyzer MVP',
      items: [
        'Launched public GitHub PR analyzer with strict URL validation and bounded immutable snapshot extraction.',
        'Implemented file-level and function-level reverse dependency graphs, multi-source BFS blast-radius traversal, and top-10% hub detection.',
        'Implemented 11 static security rules (SEC-001 to SEC-011), npm lockfile diffing + OSV.dev batch audit (SEC-012), deterministic Merge Readiness Score, and PostgreSQL commit-aware report caching.',
      ],
    },
  ];

  return (
    <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-10">
      <header className="border-b border-[#1A2630] pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#E6EDF3]">
          Changelog
        </h1>
        <p className="mt-2 text-sm text-[#9FB1BE]">
          Release history for DiffPulse static analysis, blast-radius graph visualization, security scanning, and scoped AI reviews.
        </p>
      </header>

      <div className="space-y-6">
        {releases.map((rel) => (
          <article
            key={rel.version}
            className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#E6EDF3]">
                {rel.version} · {rel.title}
              </h2>
              <span className="font-mono text-xs text-[#8DA2B2]">{rel.date}</span>
            </div>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-[#B5C5D1]">
              {rel.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </main>
  );
}
