import type {
  DependencyAdvisory,
  DependencyAuditResult,
  DependencyChangeNotice,
  SecurityFinding,
  Severity,
} from '../../types/finding.ts';

interface ParsedManifest {
  deps: Map<string, string>;
}

function parsePackageJson(raw: string | undefined): ParsedManifest {
  const deps = new Map<string, string>();
  if (!raw) return { deps };
  try {
    const json = JSON.parse(raw) as Record<string, unknown>;
    const sections = ['dependencies', 'devDependencies', 'optionalDependencies'];
    for (const sec of sections) {
      const obj = json[sec];
      if (obj && typeof obj === 'object') {
        for (const [name, ver] of Object.entries(obj as Record<string, unknown>)) {
          if (typeof ver === 'string') {
            deps.set(name, ver);
          }
        }
      }
    }
  } catch {
    // Ignore malformed JSON
  }
  return { deps };
}

function parsePackageLock(raw: string | undefined): Map<string, string> {
  const resolved = new Map<string, string>();
  if (!raw) return resolved;
  try {
    const json = JSON.parse(raw) as {
      packages?: Record<string, { version?: string }>;
      dependencies?: Record<string, { version?: string }>;
    };
    if (json.packages && typeof json.packages === 'object') {
      for (const [pkgPath, entry] of Object.entries(json.packages)) {
        if (!pkgPath || !entry?.version) continue;
        // Extract last node_modules/<pkgName>
        const marker = 'node_modules/';
        const idx = pkgPath.lastIndexOf(marker);
        if (idx === -1) continue;
        const name = pkgPath.slice(idx + marker.length);
        if (name && entry.version) {
          resolved.set(name, entry.version);
        }
      }
    } else if (json.dependencies && typeof json.dependencies === 'object') {
      for (const [name, entry] of Object.entries(json.dependencies)) {
        if (entry?.version) resolved.set(name, entry.version);
      }
    }
  } catch {
    // Ignore malformed lockfile
  }
  return resolved;
}

function isExactSemver(ver: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(ver.trim());
}

function mapOsvSeverity(vuln: Record<string, unknown>): Severity {
  const dbSpec = vuln.database_specific as { severity?: string } | undefined;
  const raw = (dbSpec?.severity ?? '').toUpperCase();
  if (raw === 'CRITICAL') return 'critical';
  if (raw === 'HIGH') return 'high';
  if (raw === 'MODERATE' || raw === 'MEDIUM') return 'medium';
  if (raw === 'LOW') return 'low';
  return 'medium';
}

function extractFixedVersion(vuln: Record<string, unknown>): string | null {
  const affected = vuln.affected as
    | Array<{ ranges?: Array<{ events?: Array<{ fixed?: string }> }> }>
    | undefined;
  if (!Array.isArray(affected)) return null;
  for (const a of affected) {
    for (const r of a.ranges ?? []) {
      for (const ev of r.events ?? []) {
        if (ev.fixed) return ev.fixed;
      }
    }
  }
  return null;
}

export interface DependencyAuditInput {
  oldPackageJson?: string;
  newPackageJson?: string;
  oldPackageLock?: string;
  newPackageLock?: string;
}

/**
 * Compares old and new npm manifests and lockfiles, identifies added/updated resolved versions
 * (without guessing ranges), and queries OSV.dev batch + advisory detail endpoints.
 */
export async function auditNpmDependencies(
  input: DependencyAuditInput,
  fetchImpl: typeof fetch = fetch
): Promise<{
  audit: DependencyAuditResult;
  findings: SecurityFinding[];
}> {
  const checkedAt = new Date().toISOString();
  const oldManifest = parsePackageJson(input.oldPackageJson);
  const newManifest = parsePackageJson(input.newPackageJson);
  const oldLock = parsePackageLock(input.oldPackageLock);
  const newLock = parsePackageLock(input.newPackageLock);
  const lockfileFound = Boolean(input.newPackageLock);

  const resolvedChanges: DependencyChangeNotice[] = [];
  const unresolvedRanges: DependencyChangeNotice[] = [];
  const seenNames = new Set<string>();

  // Direct manifest changes
  for (const [name, newRange] of newManifest.deps.entries()) {
    const oldRange = oldManifest.deps.get(name) ?? null;
    const lockedNew = newLock.get(name);
    const lockedOld = oldLock.get(name) ?? null;

    const rangeChanged = oldRange !== newRange;
    const lockedChanged = Boolean(lockedNew && lockedNew !== lockedOld);
    if (!rangeChanged && !lockedChanged) continue;

    seenNames.add(name);
    if (lockedNew) {
      resolvedChanges.push({
        packageName: name,
        previousVersion: lockedOld,
        newVersion: lockedNew,
        changeType: oldRange === null ? 'added' : 'updated',
        isDirect: true,
        resolved: true,
      });
    } else if (isExactSemver(newRange)) {
      resolvedChanges.push({
        packageName: name,
        previousVersion: oldRange,
        newVersion: newRange.trim(),
        changeType: oldRange === null ? 'added' : 'updated',
        isDirect: true,
        resolved: true,
      });
    } else {
      unresolvedRanges.push({
        packageName: name,
        previousVersion: oldRange,
        newVersion: newRange,
        changeType: oldRange === null ? 'added' : 'updated',
        isDirect: true,
        resolved: false,
      });
    }
  }

  // Transitive lockfile changes (bounded to top 80 changed packages to keep OSV batch fast)
  if (lockfileFound) {
    for (const [name, lockedNew] of newLock.entries()) {
      if (seenNames.has(name)) continue;
      const lockedOld = oldLock.get(name) ?? null;
      if (lockedOld !== lockedNew) {
        resolvedChanges.push({
          packageName: name,
          previousVersion: lockedOld,
          newVersion: lockedNew,
          changeType: lockedOld === null ? 'added' : 'updated',
          isDirect: false,
          resolved: true,
        });
      }
      if (resolvedChanges.length >= 80) break;
    }
  }

  const newPackages = [...resolvedChanges, ...unresolvedRanges].filter(
    (c) => c.changeType === 'added'
  );

  if (resolvedChanges.length === 0 && unresolvedRanges.length === 0) {
    return {
      audit: {
        status: 'no_changes',
        lockfileFound,
        checkedPackages: 0,
        advisories: [],
        newPackages: [],
        unresolvedRanges: [],
        warnings: [],
        checkedAt,
      },
      findings: [],
    };
  }

  const warnings: string[] = [];
  if (unresolvedRanges.length > 0) {
    warnings.push(
      `${unresolvedRanges.length} dependency version range(s) could not be resolved because package-lock.json was missing or did not contain an exact version. Unresolved ranges are not assumed safe.`
    );
  }

  const advisories: DependencyAdvisory[] = [];
  let osvStatus: 'completed' | 'partial' | 'unavailable' =
    unresolvedRanges.length > 0 ? 'partial' : 'completed';

  if (resolvedChanges.length > 0) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const batchResp = await fetchImpl('https://api.osv.dev/v1/querybatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: resolvedChanges.map((pkg) => ({
            package: { name: pkg.packageName, ecosystem: 'npm' },
            version: pkg.newVersion,
          })),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!batchResp.ok) {
        throw new Error(`OSV API returned HTTP ${batchResp.status}`);
      }

      const batchData = (await batchResp.json()) as {
        results?: Array<{ vulns?: Array<{ id: string }> }>;
      };

      const seenAdvisoryCanonical = new Set<string>();
      const vulnFetchJobs: Array<{ id: string; pkg: DependencyChangeNotice }> = [];

      const results = batchData.results ?? [];
      for (let i = 0; i < results.length; i++) {
        const pkg = resolvedChanges[i];
        const vulns = results[i]?.vulns ?? [];
        for (const v of vulns) {
          if (vulnFetchJobs.length < 25) {
            vulnFetchJobs.push({ id: v.id, pkg });
          }
        }
      }

      // Fetch advisory details for matched IDs
      const detailResponses = await Promise.all(
        vulnFetchJobs.map(async ({ id, pkg }) => {
          try {
            const c = new AbortController();
            const t = setTimeout(() => c.abort(), 6000);
            const r = await fetchImpl(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {
              signal: c.signal,
            });
            clearTimeout(t);
            if (!r.ok) return { id, pkg, detail: null };
            const detail = (await r.json()) as Record<string, unknown>;
            return { id, pkg, detail };
          } catch {
            return { id, pkg, detail: null };
          }
        })
      );

      for (const { id, pkg, detail } of detailResponses) {
        const aliases = Array.isArray(detail?.aliases)
          ? (detail.aliases as string[])
          : [];
        const allIds = [id, ...aliases].sort();
        const dedupeKey = `${pkg.packageName}@${pkg.newVersion}:${allIds[0]}`;
        if (seenAdvisoryCanonical.has(dedupeKey)) continue;
        seenAdvisoryCanonical.add(dedupeKey);

        const severity = detail ? mapOsvSeverity(detail) : 'medium';
        const fixedVersion = detail ? extractFixedVersion(detail) : null;
        const summary =
          typeof detail?.summary === 'string' && detail.summary.trim().length > 0
            ? detail.summary.trim()
            : `Known vulnerability advisory ${id} affecting ${pkg.packageName}@${pkg.newVersion}.`;

        advisories.push({
          id,
          aliases,
          packageName: pkg.packageName,
          version: pkg.newVersion,
          ecosystem: 'npm',
          severity,
          summary,
          fixedVersion,
          referenceUrl: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
          isDirect: pkg.isDirect,
        });
      }
    } catch (error) {
      osvStatus = 'unavailable';
      warnings.push(
        `OSV dependency vulnerability lookup could not be completed (${
          error instanceof Error ? error.message : 'network error'
        }). Unchecked dependencies are not assumed safe.`
      );
    }
  }

  const findings: SecurityFinding[] = advisories.map((adv, idx) => ({
    id: `SEC-012-${adv.packageName}-${idx + 1}`,
    ruleId: 'SEC-012',
    severity: adv.severity,
    confidence: 'high',
    title: `Vulnerable dependency: ${adv.packageName}@${adv.version} (${adv.id})`,
    description: adv.summary,
    filePath: lockfileFound ? 'package-lock.json' : 'package.json',
    line: 1,
    evidence: `${adv.packageName}@${adv.version} (${[adv.id, ...adv.aliases].join(', ')})`,
    recommendation: adv.fixedVersion
      ? `Upgrade ${adv.packageName} to version ${adv.fixedVersion} or later.`
      : `Review advisory ${adv.id} and replace or mitigate ${adv.packageName}.`,
    source: 'osv',
    introducedInPr: true,
  }));

  return {
    audit: {
      status: osvStatus,
      lockfileFound,
      checkedPackages: resolvedChanges.length,
      advisories,
      newPackages,
      unresolvedRanges,
      warnings,
      checkedAt,
    },
    findings,
  };
}
