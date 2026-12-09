import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parseGitHubPrUrl } from '../github/url';
import { extractFileAst } from './ast';
import { detectChangedFunctions, rangesOverlap } from './diff';
import { buildFileDependencyGraph, buildFunctionCallGraph } from './dependencies';
import { buildBlastRadiusPayload, calculateBlastRadius, computeHubMetrics } from './blast-radius';
import { diffSecurityFindings, scanSourceSecurity } from '../security/scanner';
import { redactSecrets } from '../security/secrets';
import { auditNpmDependencies } from '../security/dependencies';
import { calculateMergeReadinessScore } from '../scoring/calculate-score';
import { buildReportCacheKey } from '../pipeline/cache-key';
import { verifyGitHubWebhookSignature } from '../github/webhook';

test('parseGitHubPrUrl accepts valid public PR URLs and rejects unsafe or non-GitHub inputs', () => {
  const valid = parseGitHubPrUrl('https://github.com/vercel/next.js/pull/12345');
  assert.deepEqual(valid, {
    owner: 'vercel',
    repo: 'next.js',
    pullNumber: 12345,
    canonicalUrl: 'https://github.com/vercel/next.js/pull/12345',
  });

  // Rejects SSRF / arbitrary hosts / traversal / query tricks / non-pull paths
  assert.equal(parseGitHubPrUrl('http://127.0.0.1:3000/a/b/pull/1'), null);
  assert.equal(parseGitHubPrUrl('https://evil.com/owner/repo/pull/42'), null);
  assert.equal(parseGitHubPrUrl('https://github.com/owner/repo/issues/42'), null);
  assert.equal(parseGitHubPrUrl('https://github.com/owner/../repo/pull/42'), null);
  assert.equal(parseGitHubPrUrl('https://github.com/owner/repo/pull/42?token=secret'), null);
  assert.equal(parseGitHubPrUrl('https://user:pass@github.com/owner/repo/pull/42'), null);
});

test('extractFileAst extracts declarations, arrows, class methods, constructors, nested functions, and calls', () => {
  const code = `
import { helper } from './helper';
export function calculateDiscount(price: number) {
  function innerClamp(v: number) { return Math.max(0, v); }
  return innerClamp(helper(price * 0.2));
}
export const formatPrice = (n: number) => \`$\${n.toFixed(2)}\`;
export class PaymentService {
  constructor(private rate: number) {}
  processPayment(amount: number) {
    return calculateDiscount(amount);
  }
}
`;
  const ast = extractFileAst('src/payment.ts', code);
  const qualified = ast.functions.map((f) => f.qualifiedName);
  assert.ok(qualified.includes('calculateDiscount'));
  assert.ok(qualified.includes('calculateDiscount.innerClamp'));
  assert.ok(qualified.includes('formatPrice'));
  assert.ok(qualified.includes('PaymentService.constructor'));
  assert.ok(qualified.includes('PaymentService.processPayment'));

  const calc = ast.functions.find((f) => f.qualifiedName === 'calculateDiscount')!;
  assert.equal(calc.id, 'src/payment.ts::calculateDiscount');
  assert.equal(calc.exported, true);
  assert.ok(calc.startLine < calc.endLine);

  const proc = ast.functions.find((f) => f.qualifiedName === 'PaymentService.processPayment')!;
  assert.equal(proc.id, 'src/payment.ts::PaymentService.processPayment');
  assert.ok(proc.calls.includes('calculateDiscount'));
});

test('detectChangedFunctions maps diff hunks to modified, added, deleted functions and top-level changes', () => {
  const oldCode = `export function keepMe() {
  return 1;
}
export function calculateDiscount(price: number) {
  return price * 0.1;
}
export function removedFn() {
  return 0;
}`;
  const newCode = `export function keepMe() {
  return 1;
}
export function calculateDiscount(price: number) {
  return price * 0.2;
}
export function addedFn() {
  return 42;
}`;

  const oldAst = extractFileAst('src/discount.ts', oldCode);
  const newAst = extractFileAst('src/discount.ts', newCode);
  const patch = `@@ -4,6 +4,6 @@
 export function calculateDiscount(price: number) {
-  return price * 0.1;
+  return price * 0.2;
 }
-export function removedFn() {
-  return 0;
+export function addedFn() {
+  return 42;
 }`;

  assert.equal(rangesOverlap(4, 6, 5, 5), true);
  assert.equal(rangesOverlap(1, 3, 5, 5), false);

  const res = detectChangedFunctions({
    filePath: 'src/discount.ts',
    oldFunctions: oldAst.functions,
    newFunctions: newAst.functions,
    patch,
  });

  const byName = new Map(res.changedFunctions.map((f) => [f.name, f.changeType]));
  assert.equal(byName.get('calculateDiscount'), 'modified');
  assert.equal(byName.get('addedFn'), 'added');
  assert.equal(byName.get('removedFn'), 'deleted');
  assert.equal(byName.has('keepMe'), false);
});

test('reverse dependency graph and multi-source BFS handle cycles, multi-root min depths, and hub scores', () => {
  const files = new Map<string, string>([
    ['src/discount.ts', `export function calculateDiscount(p: number) { return p * 0.2; }`],
    ['src/cart.ts', `import { calculateDiscount } from './discount'; export function calculateTotal(p: number) { return p - calculateDiscount(p); }`],
    ['src/pricing.ts', `import { calculateDiscount } from './discount'; export function getQuote(p: number) { return calculateDiscount(p); }`],
    ['src/checkout.ts', `import { calculateTotal } from './cart'; export function checkout(p: number) { return calculateTotal(p); }`],
    ['src/api.ts', `import { checkout } from './checkout'; import { getQuote } from './pricing'; export function handler(p: number) { return checkout(p) + getQuote(p); }`],
  ]);

  const asts = new Map(
    Array.from(files.entries()).map(([p, c]) => [p, extractFileAst(p, c)])
  );
  const fileGraph = buildFileDependencyGraph(asts);
  const visited = calculateBlastRadius(fileGraph.reverseAdjacency, ['src/discount.ts'], 10);

  assert.equal(visited.get('src/discount.ts'), 0);
  assert.equal(visited.get('src/cart.ts'), 1);
  assert.equal(visited.get('src/pricing.ts'), 1);
  assert.equal(visited.get('src/checkout.ts'), 2);
  // api.ts is reached via pricing.ts (depth 2) AND checkout.ts (depth 3); BFS gives min depth 2
  assert.equal(visited.get('src/api.ts'), 2);

  // Cyclic graph termination test
  const cyclicReverse = new Map<string, string[]>([
    ['a.ts', ['b.ts']],
    ['b.ts', ['c.ts']],
    ['c.ts', ['a.ts']],
  ]);
  const cyclicVisited = calculateBlastRadius(cyclicReverse, ['a.ts'], 10);
  assert.equal(cyclicVisited.size, 3);
  assert.equal(cyclicVisited.get('c.ts'), 2);

  // Hub score verification
  const hubs = computeHubMetrics(fileGraph.reverseAdjacency, fileGraph.nodes.length);
  assert.equal(hubs.get('src/discount.ts')?.directDependents, 2);
  assert.equal(hubs.get('src/discount.ts')?.hubScore, 0.5);
  assert.equal(hubs.get('src/discount.ts')?.isHub, true);

  // Function call graph verification
  const { graph: fnGraph, symbolsById } = buildFunctionCallGraph(asts);
  const fnPayload = buildBlastRadiusPayload({
    kind: 'function',
    graph: fnGraph,
    changedIds: ['src/discount.ts::calculateDiscount'],
    symbolsById,
  });
  assert.ok(fnPayload.nodes.some((n) => n.id === 'src/cart.ts::calculateTotal' && n.depth === 1));
  assert.ok(fnPayload.nodes.some((n) => n.id === 'src/checkout.ts::checkout' && n.depth === 2));
});

test('security scanner detects rules, filters pre-existing findings, and never leaks synthetic secrets', () => {
  const syntheticToken = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6';
  const oldCode = `export function oldSafe() { return 1; }`;
  const newCode = `
export function risky(userInput: string) {
  const token = "${syntheticToken}";
  const q = \`SELECT * FROM users WHERE id = \${userInput}\`;
  const out = eval(userInput);
  return { token, q, out };
}
`;
  const oldFindings = scanSourceSecurity('src/risky.ts', oldCode);
  const newFindings = scanSourceSecurity('src/risky.ts', newCode);
  const introduced = diffSecurityFindings(oldFindings, newFindings);

  const ruleIds = new Set(introduced.map((f) => f.ruleId));
  assert.ok(ruleIds.has('SEC-001'));
  assert.ok(ruleIds.has('SEC-004'));
  assert.ok(ruleIds.has('SEC-006'));

  // Raw synthetic token MUST NOT appear anywhere in finding evidence or descriptions
  for (const f of introduced) {
    assert.equal(f.evidence.includes(syntheticToken), false);
    assert.equal(f.description.includes(syntheticToken), false);
  }
  assert.equal(redactSecrets(`const k = "${syntheticToken}"`).includes(syntheticToken), false);
});

test('OSV dependency scanner marks unresolved version ranges when lockfile is absent and parses resolved advisories', async () => {
  // Without lockfile: range ^1.6.0 must be marked unresolved, never guessed
  const unresolvedRes = await auditNpmDependencies({
    oldPackageJson: JSON.stringify({ dependencies: {} }),
    newPackageJson: JSON.stringify({ dependencies: { axios: '^1.6.0' } }),
  });
  assert.equal(unresolvedRes.audit.lockfileFound, false);
  assert.equal(unresolvedRes.audit.unresolvedRanges.length, 1);
  assert.equal(unresolvedRes.audit.unresolvedRanges[0].packageName, 'axios');

  // With lockfile + mocked OSV response
  const mockFetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes('querybatch')) {
      return new Response(
        JSON.stringify({ results: [{ vulns: [{ id: 'GHSA-test-1234' }] }] }),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify({
        id: 'GHSA-test-1234',
        aliases: ['CVE-2026-0001'],
        summary: 'Test vulnerability advisory',
        database_specific: { severity: 'HIGH' },
        affected: [{ ranges: [{ events: [{ fixed: '4.17.21' }] }] }],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const resolvedRes = await auditNpmDependencies(
    {
      oldPackageJson: JSON.stringify({ dependencies: {} }),
      newPackageJson: JSON.stringify({ dependencies: { lodash: '^4.17.20' } }),
      oldPackageLock: JSON.stringify({ packages: {} }),
      newPackageLock: JSON.stringify({
        packages: { 'node_modules/lodash': { version: '4.17.20' } },
      }),
    },
    mockFetch
  );
  assert.equal(resolvedRes.audit.advisories.length, 1);
  assert.equal(resolvedRes.audit.advisories[0].fixedVersion, '4.17.21');
  assert.equal(resolvedRes.findings[0].ruleId, 'SEC-012');
});

test('calculateMergeReadinessScore matches blueprint worked example, enforces critical cap, and flags provisional scans', () => {
  // Worked example from Section 12:
  // S = 0.40 (1 high + 1 medium + 1 low = 8/20), B = 0.30 (6/20), D = 0.15 (1 medium + 1 low = 3/20), C = 0.20 (200/1000)
  // R = 0.35*0.40 + 0.30*0.30 + 0.20*0.15 + 0.15*0.20 = 0.14 + 0.09 + 0.03 + 0.03 = 0.29 => Readiness = 71
  const worked = calculateMergeReadinessScore({
    staticSecurityFindings: [
      { id: '1', ruleId: 'SEC-006', severity: 'high', confidence: 'high', title: '', description: '', filePath: 'a.ts', line: 1, evidence: '', recommendation: '', source: 'static' },
      { id: '2', ruleId: 'SEC-004', severity: 'medium', confidence: 'high', title: '', description: '', filePath: 'a.ts', line: 2, evidence: '', recommendation: '', source: 'static' },
      { id: '3', ruleId: 'SEC-011', severity: 'low', confidence: 'low', title: '', description: '', filePath: 'a.ts', line: 3, evidence: '', recommendation: '', source: 'static' },
    ],
    dependencyAudit: {
      status: 'completed',
      lockfileFound: true,
      checkedPackages: 2,
      advisories: [
        { id: 'A1', aliases: [], packageName: 'p1', version: '1.0.0', ecosystem: 'npm', severity: 'medium', summary: '', fixedVersion: null, referenceUrl: null, isDirect: true },
        { id: 'A2', aliases: [], packageName: 'p2', version: '1.0.0', ecosystem: 'npm', severity: 'low', summary: '', fixedVersion: null, referenceUrl: null, isDirect: true },
      ],
      newPackages: [],
      unresolvedRanges: [],
      warnings: [],
      checkedAt: new Date().toISOString(),
    },
    impactedUnchangedFiles: 6,
    addedSourceLines: 150,
    deletedSourceLines: 50,
    snapshotAvailable: true,
  });
  assert.equal(worked.score, 71);
  assert.equal(worked.interpretation, 'Manual review recommended');
  assert.equal(worked.provisional, false);

  // Critical finding caps Readiness at 39
  const capped = calculateMergeReadinessScore({
    staticSecurityFindings: [
      { id: 'c1', ruleId: 'SEC-002', severity: 'critical', confidence: 'high', title: '', description: '', filePath: 'a.ts', line: 1, evidence: '[REDACTED_PRIVATE_KEY]', recommendation: '', source: 'static' },
    ],
    dependencyAudit: {
      status: 'no_changes',
      lockfileFound: true,
      checkedPackages: 0,
      advisories: [],
      newPackages: [],
      unresolvedRanges: [],
      warnings: [],
      checkedAt: new Date().toISOString(),
    },
    impactedUnchangedFiles: 0,
    addedSourceLines: 10,
    deletedSourceLines: 0,
    snapshotAvailable: false,
  });
  assert.equal(capped.score, 39);
  assert.equal(capped.cappedByCritical, true);
  assert.equal(capped.provisional, true);
});

test('cache key determinism and raw-body HMAC-SHA256 webhook verification', () => {
  const k1 = buildReportCacheKey({
    repositoryId: 101,
    prNumber: 42,
    baseSha: 'abc',
    headSha: 'def',
    mergeBaseSha: 'abc',
    analyzerVersion: '1.0.0',
    aiEnabled: true,
    aiModel: 'gemini-4-hydrogen',
  });
  const k2 = buildReportCacheKey({
    repositoryId: 101,
    prNumber: 42,
    baseSha: 'abc',
    headSha: 'def',
    mergeBaseSha: 'abc',
    analyzerVersion: '1.0.0',
    aiEnabled: false,
    aiModel: null,
  });
  assert.notEqual(k1, k2);
  assert.equal(k1.length, 64);

  const secret = 'test-webhook-secret-value';
  const payload = Buffer.from(JSON.stringify({ action: 'opened', number: 42 }), 'utf8');
  const validSig = 'sha256=' + createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyGitHubWebhookSignature(payload, validSig, secret), true);
  assert.equal(verifyGitHubWebhookSignature(payload, validSig.slice(0, -2) + '00', secret), false);
  assert.equal(verifyGitHubWebhookSignature(Buffer.from('tampered'), validSig, secret), false);
  assert.equal(verifyGitHubWebhookSignature(payload, undefined, secret), false);
});
