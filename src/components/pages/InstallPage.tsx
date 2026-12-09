import React, { useState } from 'react';
import { Check, ShieldCheck, AlertCircle } from 'lucide-react';

export function InstallPage() {
  const [payload, setPayload] = useState(
    JSON.stringify(
      {
        action: 'opened',
        number: 42,
        repository: { id: 981234, full_name: 'acme-commerce/checkout-engine', private: false },
      },
      null,
      2
    )
  );
  const [secret, setSecret] = useState('example-webhook-secret');
  const [signatureInput, setSignatureInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<{
    computedSignature: string;
    verified: boolean;
  } | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const handleVerifyTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError(null);
    try {
      const resp = await fetch('/api/webhook/verify-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload,
          secret,
          signature: signatureInput.trim() || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setVerifyError(data?.error?.message || 'Verification test failed.');
        return;
      }
      setVerifyResult(data);
    } catch {
      setVerifyError('Network error running signature check.');
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8 space-y-12">
      <header className="border-b border-[#1A2630] pb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#E6EDF3]">
          GitHub App Integration
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#9FB1BE]">
          Automate DiffPulse reports on every public pull request with raw-body HMAC-SHA256 webhook verification, delivery deduplication, and single-comment updates.
        </p>
      </header>

      {/* Permissions & Events */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-6">
          <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
            Minimal Required Permissions
          </h2>
          <ul className="mt-4 space-y-2.5 text-xs text-[#C3D1DC]">
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
              <span>
                <strong>Contents (Read-only):</strong> Fetch immutable merge-base and head snapshots for AST parsing.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
              <span>
                <strong>Metadata (Read-only):</strong> Verify public repository visibility and numeric repository ID.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
              <span>
                <strong>Pull requests (Read &amp; Write):</strong> Read PR diffs and update a single bot-authored summary comment.
              </span>
            </li>
          </ul>
        </div>

        <div className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-6">
          <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
            Webhook Configuration
          </h2>
          <dl className="mt-4 space-y-3 text-xs">
            <div>
              <dt className="text-[#8DA2B2]">Webhook Endpoint</dt>
              <dd className="mt-1 rounded bg-[#0B1217] px-3 py-2 font-mono text-teal-300">
                POST /api/webhook/github
              </dd>
            </div>
            <div>
              <dt className="text-[#8DA2B2]">Subscribed Events</dt>
              <dd className="mt-1 font-mono text-[#D0DCE4]">
                pull_request (opened, reopened, synchronize, ready_for_review) · installation · installation_repositories
              </dd>
            </div>
            <div>
              <dt className="text-[#8DA2B2]">Visibility Policy</dt>
              <dd className="mt-1 text-[#C3D1DC]">
                Public repositories only. Private repositories are rejected even if the App is installed.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Example Bot Comment Preview */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-[#E6EDF3]">
          Example Automated PR Comment
        </h2>
        <p className="text-xs text-[#8DA2B2]">
          DiffPulse embeds a hidden marker (<code className="font-mono text-teal-300">&lt;!-- diffpulse-report --&gt;</code>) and checks current PR revision SHAs so stale jobs never overwrite newer commits and each PR receives only one updated comment.
        </p>

        <div className="rounded-lg border border-[#243644] bg-[#0F1820] overflow-hidden">
          <div className="border-b border-[#1D2B36] bg-[#14212B] px-4 py-2.5 text-xs text-[#9FB1BE]">
            <strong className="font-mono text-[#E6EDF3]">diffpulse[bot]</strong> commented on pull request #42
          </div>
          <div className="p-5 space-y-3 text-sm text-[#D0DCE4]">
            <h3 className="font-display text-base font-bold text-[#E6EDF3]">
              DiffPulse Analysis Report — 72/100
            </h3>
            <p className="text-xs leading-relaxed">
              <strong>Manual review recommended.</strong> Changed functions: 3 · Impacted files: 6 · High-risk findings: 1 · Dependency vulnerabilities: 1 · Suggested tests: 3.
            </p>
            <p className="text-xs leading-relaxed text-[#B5C5D1]">
              Review pricing discount null-handling and affected checkout callers. View interactive blast-radius report: <span className="text-teal-300 underline">https://diffpulse.app/report/demo</span>.
            </p>
            <p className="border-t border-[#1A2630] pt-2.5 text-[11px] text-[#7B90A0]">
              Static and AI-assisted analysis; human review and testing remain required. No raw secret values or sensitive code in comments.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive HMAC-SHA256 Webhook Signature Verifier */}
      <section className="rounded-lg border border-[#1D2B36] bg-[#101A21] p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-teal-400" />
          <h2 className="font-display text-base font-semibold text-[#E6EDF3]">
            Interactive HMAC-SHA256 Webhook Signature Tester
          </h2>
        </div>
        <p className="mt-1 text-xs text-[#8DA2B2]">
          Verify how DiffPulse computes and validates <code className="font-mono">X-Hub-Signature-256</code> on raw request bytes using <code className="font-mono">crypto.timingSafeEqual</code> before JSON parsing.
        </p>

        <form onSubmit={handleVerifyTest} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wh-secret" className="block text-xs font-medium text-[#C3D1DC]">
                Test Webhook Secret
              </label>
              <input
                id="wh-secret"
                type="text"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-[#243644] bg-[#0B1217] px-3 py-2 font-mono text-xs text-[#E6EDF3] focus:border-teal-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="wh-sig" className="block text-xs font-medium text-[#C3D1DC]">
                Signature to Check (leave blank to auto-compute)
              </label>
              <input
                id="wh-sig"
                type="text"
                value={signatureInput}
                onChange={(e) => setSignatureInput(e.target.value)}
                placeholder="sha256=..."
                className="mt-1.5 w-full rounded-md border border-[#243644] bg-[#0B1217] px-3 py-2 font-mono text-xs text-[#E6EDF3] placeholder-[#607585] focus:border-teal-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wh-payload" className="block text-xs font-medium text-[#C3D1DC]">
              Raw JSON Payload
            </label>
            <textarea
              id="wh-payload"
              rows={5}
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#243644] bg-[#0B1217] p-3 font-mono text-xs text-[#E6EDF3] focus:border-teal-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            className="rounded-lg bg-teal-400 px-4 py-2 text-xs font-semibold text-[#061419] hover:bg-teal-300 transition-colors"
          >
            Compute &amp; Verify Signature
          </button>

          {verifyError && (
            <div className="flex items-center gap-2 text-xs text-red-300">
              <AlertCircle className="h-4 w-4" />
              {verifyError}
            </div>
          )}

          {verifyResult && (
            <div className="rounded-md border border-[#243644] bg-[#0B1217] p-3.5 text-xs space-y-1.5">
              <div>
                <span className="text-[#8DA2B2]">Result: </span>
                <strong className={verifyResult.verified ? 'text-emerald-400' : 'text-red-400'}>
                  {verifyResult.verified ? 'VALID (timingSafeEqual match)' : 'REJECTED (signature mismatch)'}
                </strong>
              </div>
              <div className="font-mono text-[11px] text-teal-300 break-all">
                X-Hub-Signature-256: {verifyResult.computedSignature}
              </div>
            </div>
          )}
        </form>
      </section>
    </main>
  );
}
