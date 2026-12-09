export function PrivacyPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8 space-y-8">
      <header className="border-b border-[#1A2630] pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#E6EDF3]">
          Privacy, Code Processing &amp; Retention
        </h1>
        <p className="mt-2 text-sm text-[#9FB1BE]">
          Transparent disclosure of how DiffPulse handles public GitHub repositories, secret redaction, optional AI processing, and report retention.
        </p>
      </header>

      <section className="space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-[#E6EDF3]">
          Public Repositories Only
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          DiffPulse enforces public repository visibility at submission time, including source repositories for forked pull requests. Private repositories are rejected. Repository code is parsed strictly in memory to extract syntax trees and dependency edges; DiffPulse never executes untrusted repository code, install scripts, or build commands.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-[#E6EDF3]">
          Secret Redaction &amp; Minimized Storage
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          Potential API keys, tokens, passwords, and private keys detected during static scanning are replaced with <code className="font-mono text-xs text-teal-300">[REDACTED_SECRET]</code> before logging, database persistence, AI prompt assembly, or report rendering. Full repository archives, complete source files, and raw AI prompts are never stored in PostgreSQL.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-[#E6EDF3]">
          Optional Third-Party AI Processing (Google Gemini)
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          Scoped Gemini AI logic review is explicitly opt-in. When enabled, DiffPulse sends only the top ranked changed functions (up to 10), immediate caller/callee signatures, and redacted static findings from public repositories to the configured Gemini API model. Users can disable AI review on any submission and receive a complete static analysis report. Review applicable Gemini API data-use terms before enabling AI review on sensitive open-source repositories.
        </p>
      </section>

      <section className="space-y-2.5">
        <h2 className="font-display text-lg font-semibold text-[#E6EDF3]">
          Report Visibility, 30-Day Retention &amp; Takedown
        </h2>
        <p className="text-sm leading-relaxed text-[#B5C5D1]">
          Generated reports are stored with unlisted UUID URLs and expire automatically after 30 days. OSV dependency vulnerability data follows a 24-hour freshness policy. Signed-in users who submit a report can delete it immediately at any time from the report header or their Saved Reports page.
        </p>
      </section>
    </main>
  );
}
