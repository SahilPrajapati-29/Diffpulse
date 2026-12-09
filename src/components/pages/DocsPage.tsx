export function DocsPage() {
  const securityRules = [
    ['SEC-001', 'Potential hardcoded API key', 'High', 'Regex + Shannon entropy (>= 3.5)'],
    ['SEC-002', 'Potential private key in source', 'Critical', 'PEM private key header check'],
    ['SEC-003', 'Hardcoded password', 'High', 'Sensitive identifier literal assignment'],
    ['SEC-004', 'eval()', 'Medium', 'AST CallExpression inspection'],
    ['SEC-005', 'Dynamic Function() construction', 'Medium', 'AST NewExpression / CallExpression'],
    ['SEC-006', 'SQL query interpolation', 'High', 'AST template literal / concat with SQL keywords'],
    ['SEC-007', 'Dynamic shell command construction', 'High', 'AST exec/execSync/spawn with dynamic args'],
    ['SEC-008', 'Disabled TLS verification', 'High', 'rejectUnauthorized: false / NODE_TLS_REJECT_UNAUTHORIZED=0'],
    ['SEC-009', 'Potential unsafe innerHTML', 'Medium', 'AST innerHTML / dangerouslySetInnerHTML'],
    ['SEC-010', 'Weak cryptographic hashing', 'Medium', 'AST createHash("md5" | "sha1")'],
    ['SEC-011', 'Potential sensitive-data logging', 'Medium', 'AST console.* referencing secret/token/password'],
    ['SEC-012', 'Newly introduced vulnerable dependency', 'Variable', 'Lockfile diff + OSV.dev batch API'],
  ];

  const limits = [
    ['Changed files per PR', '50'],
    ['Analyzed JS/TS source files', '500'],
    ['Individual source file size', '250 KB'],
    ['Compressed repository archive', '10 MB'],
    ['Extracted source data', '30 MB'],
    ['Displayed graph nodes', '150'],
    ['Default visible graph depth', '3 hops'],
    ['Scoped AI-reviewed functions', '10'],
    ['Concurrent analysis jobs', '2'],
  ];

  return (
    <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-12">
      <header className="border-b border-[#1A2630] pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#E6EDF3]">
          Methodology &amp; Technical Reference
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#9FB1BE]">
          How DiffPulse parses pull requests, builds reverse dependency graphs, scans for introduced security risks, audits npm dependencies, and computes the deterministic Merge Readiness Score.
        </p>
      </header>

      {/* Supported Languages & Scope */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
          1. Supported Languages &amp; Static Parsing
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          DiffPulse parses public repositories containing JavaScript and TypeScript (<code className="font-mono text-teal-300">.js</code>, <code className="font-mono text-teal-300">.jsx</code>, <code className="font-mono text-teal-300">.ts</code>, <code className="font-mono text-teal-300">.tsx</code>, <code className="font-mono text-teal-300">.mjs</code>, <code className="font-mono text-teal-300">.cjs</code>, <code className="font-mono text-teal-300">.mts</code>, <code className="font-mono text-teal-300">.cts</code>) along with npm manifests (<code className="font-mono text-teal-300">package.json</code> and <code className="font-mono text-teal-300">package-lock.json</code>). Source files are parsed strictly as syntax trees — repository code, scripts, and dependencies are never installed or executed.
        </p>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          Diff hunks are mapped onto AST function boundaries using interval overlap:{' '}
          <code className="rounded bg-[#101A21] px-2 py-0.5 font-mono text-xs text-teal-300">
            max(functionStart, diffStart) &lt;= min(functionEnd, diffEnd)
          </code>
          . Old snapshots detect deleted symbols and renamed paths, while head snapshots detect added and modified functions.
        </p>
      </section>

      {/* Reverse Graph & Multi-Source BFS */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
          2. Reverse Dependency Graph &amp; Multi-Source BFS
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          Normal imports point from consumer to dependency (for example, <code className="font-mono text-xs text-[#E6EDF3]">checkout.ts → cart.ts → discount.ts</code>). To trace downstream blast radius, DiffPulse reverses the adjacency list (<code className="font-mono text-xs text-[#E6EDF3]">discount.ts → cart.ts → checkout.ts</code>) and executes multi-source breadth-first search (BFS) seeded with all changed files or functions simultaneously.
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-[#B5C5D1]">
          <li>
            <strong>Time &amp; memory complexity:</strong> <code className="font-mono text-xs">O(V + E)</code> traversal time and <code className="font-mono text-xs">O(V)</code> memory with a visited distance map that safely terminates circular dependencies.
          </li>
          <li>
            <strong>Impact levels:</strong> Depth 0 = changed in PR, Depth 1 = direct dependent, Depth 2+ = transitive indirect dependent.
          </li>
          <li>
            <strong>Hub Score:</strong>{' '}
            <code className="font-mono text-xs text-teal-300">
              directDependents(v) / max(1, N - 1)
            </code>{' '}
            identifies shared modules in the top 10% by direct consumer count.
          </li>
          <li>
            <strong>Honest coverage:</strong> Static reachability indicates potential impact, not guaranteed runtime breakage. Dynamic imports and unresolved expressions are explicitly surfaced.
          </li>
        </ul>
      </section>

      {/* Deterministic Security Rules */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
          3. Deterministic Security Engine (SEC-001 to SEC-012)
        </h2>
        <p className="text-sm text-[#B5C5D1]">
          Findings are computed on both the merge-base snapshot and the head snapshot so pre-existing findings are filtered out and only newly introduced risks are reported. Any detected credential is replaced with <code className="font-mono text-xs text-teal-300">[REDACTED_SECRET]</code> before storage, AI prompts, or rendering.
        </p>
        <div className="overflow-x-auto rounded-lg border border-[#1D2B36] bg-[#101A21]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                <th className="px-4 py-3 font-medium">Rule ID</th>
                <th className="px-4 py-3 font-medium">Detection</th>
                <th className="px-4 py-3 font-medium">Default Severity</th>
                <th className="px-4 py-3 font-medium">Method</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#18242D]">
              {securityRules.map(([id, det, sev, method]) => (
                <tr key={id}>
                  <td className="px-4 py-2.5 font-mono text-teal-300">{id}</td>
                  <td className="px-4 py-2.5 text-[#E6EDF3]">{det}</td>
                  <td className="px-4 py-2.5 font-mono text-[#C3D1DC]">{sev}</td>
                  <td className="px-4 py-2.5 text-[#9FB1BE]">{method}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Merge Readiness Score Formula */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
          4. Merge Readiness Score (v1.0.0)
        </h2>
        <p className="text-sm text-[#B5C5D1]">
          The readiness score is a deterministic heuristic derived purely from verified static metrics — never generated by an LLM. Each factor is normalized to <code className="font-mono text-xs">0–1</code>:
        </p>
        <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5 font-mono text-xs leading-relaxed text-[#D0DCE4]">
          <div>S (Security, 35%) = min(1, (10·Nc + 5·Nh + 2·Nm + Nl) / 20)</div>
          <div>B (Blast radius, 30%) = min(1, impactedUnchangedFiles / 20)</div>
          <div>D (Dependency risk, 20%) = min(1, (10·DNc + 5·DNh + 2·DNm + DNl) / 20)</div>
          <div>C (Change complexity, 15%) = min(1, (addedLines + deletedLines) / 1000)</div>
          <div className="mt-3 text-teal-300">
            Risk R = 0.35·S + 0.30·B + 0.20·D + 0.15·C
          </div>
          <div className="text-teal-300">
            Readiness = round(100 × (1 − R))  [capped at 39 if any high-confidence critical finding exists]
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          {[
            ['80–100', 'Lower detected risk', 'text-emerald-400'],
            ['60–79', 'Manual review recommended', 'text-amber-300'],
            ['40–59', 'High-risk changes', 'text-orange-400'],
            ['0–39', 'Critical review required', 'text-red-400'],
          ].map(([band, label, cls]) => (
            <div key={band} className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-3.5">
              <div className={`font-mono text-sm font-bold ${cls}`}>{band}</div>
              <div className="mt-1 text-[#9FB1BE]">{label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Resource Bounds */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-bold text-[#E6EDF3]">
          5. Resource Bounds &amp; REST API
        </h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-[#1D2B36] bg-[#101A21]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1D2B36] text-[#7B90A0]">
                  <th className="px-4 py-2.5 font-medium">Resource Limit</th>
                  <th className="px-4 py-2.5 text-right font-medium">Bound</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18242D]">
                {limits.map(([name, val]) => (
                  <tr key={name}>
                    <td className="px-4 py-2 text-[#D0DCE4]">{name}</td>
                    <td className="px-4 py-2 text-right font-mono text-teal-300">{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-5 text-xs space-y-2.5 font-mono">
            <h3 className="font-display text-sm font-semibold text-[#E6EDF3] font-sans">
              REST API Endpoints
            </h3>
            <div className="text-[#C3D1DC]">
              <span className="text-teal-300">POST</span> /api/analyze — Submit public PR URL
            </div>
            <div className="text-[#C3D1DC]">
              <span className="text-sky-300">GET</span> /api/reports/:id — Retrieve sanitized report
            </div>
            <div className="text-[#C3D1DC]">
              <span className="text-sky-300">GET</span> /api/reports/:id/status — Poll workflow stage
            </div>
            <div className="text-[#C3D1DC]">
              <span className="text-teal-300">POST</span> /api/feedback — Submit helpfulness feedback
            </div>
            <div className="text-[#C3D1DC]">
              <span className="text-teal-300">POST</span> /api/webhook/github — Signed GitHub App events
            </div>
            <div className="text-[#C3D1DC]">
              <span className="text-sky-300">GET</span> /api/health — Service health check
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
