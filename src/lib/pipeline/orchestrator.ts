import {
  completeReport,
  failReport,
  updateReportProgress,
} from '../../db/queries.ts';
import type { AnalysisResultPayload, ChangedFileSummary } from '../../types/report.ts';
import type { ChangedFunctionInfo } from '../../types/graph.ts';
import type { SecurityFinding } from '../../types/finding.ts';
import {
  extractFileAst,
  isSupportedSourceFile,
  type FileAstSummary,
} from '../analyzer/ast.ts';
import { computeFallbackPatch, detectChangedFunctions } from '../analyzer/diff.ts';
import {
  buildFileDependencyGraph,
  buildFunctionCallGraph,
} from '../analyzer/dependencies.ts';
import { buildBlastRadiusPayload } from '../analyzer/blast-radius.ts';
import { diffSecurityFindings, scanSourceSecurity } from '../security/scanner.ts';
import { auditNpmDependencies } from '../security/dependencies.ts';
import { calculateMergeReadinessScore } from '../scoring/calculate-score.ts';
import { buildScopedAiContext } from '../ai/context.ts';
import { runScopedGeminiReview } from '../ai/gemini.ts';
import {
  AnalysisBoundError,
  createGitHubClient,
  fetchBoundedRepoSnapshot,
  fetchPrFiles,
  fetchSingleFileContent,
  RESOURCE_LIMITS,
  type GitHubPrMetadata,
} from '../github/client.ts';

export const ANALYZER_VERSION = process.env.ANALYZER_VERSION || '1.0.0';
const MAX_CONCURRENT_JOBS = 2;

interface QueuedJob {
  reportId: string;
  prMeta: GitHubPrMetadata;
  aiEnabled: boolean;
}

const pendingQueue: QueuedJob[] = [];
const activeReportIds = new Set<string>();
let runningCount = 0;

export function enqueueAnalysisJob(job: QueuedJob): void {
  if (activeReportIds.has(job.reportId)) return;
  activeReportIds.add(job.reportId);
  pendingQueue.push(job);
  drainQueue();
}

function drainQueue(): void {
  while (runningCount < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const next = pendingQueue.shift()!;
    runningCount += 1;
    void runAnalysisJob(next)
      .catch((err) => {
        console.error(`Unhandled error in analysis job ${next.reportId}:`, err);
      })
      .finally(() => {
        runningCount -= 1;
        activeReportIds.delete(next.reportId);
        drainQueue();
      });
  }
}

async function runAnalysisJob(job: QueuedJob): Promise<void> {
  const startedAt = Date.now();
  const { reportId, prMeta, aiEnabled } = job;
  const octokit = createGitHubClient();

  try {
    // Stage 1: Fetch changed PR files
    await updateReportProgress(reportId, 'running', 'fetching_pr', 12);
    const { files: prFiles, truncated: changedFilesTruncated } = await fetchPrFiles(
      octokit,
      prMeta.owner,
      prMeta.repo,
      prMeta.pullNumber
    );

    const priorityHeadFiles = new Set<string>();
    const priorityOldFiles = new Set<string>();
    for (const f of prFiles) {
      priorityHeadFiles.add(f.filename);
      priorityOldFiles.add(f.previousFilename ?? f.filename);
    }

    // Stage 2: Fetch bounded immutable snapshots (merge-base and head)
    await updateReportProgress(reportId, 'running', 'fetching_snapshots', 26);
    const oldRef = prMeta.mergeBaseSha ?? prMeta.baseSha;
    const [oldSnapshot, headSnapshot] = await Promise.all([
      fetchBoundedRepoSnapshot(octokit, prMeta.owner, prMeta.repo, oldRef, priorityOldFiles),
      fetchBoundedRepoSnapshot(
        octokit,
        prMeta.headRepoOwner,
        prMeta.headRepoName,
        prMeta.headSha,
        priorityHeadFiles
      ),
    ]);

    const oldFiles = new Map(oldSnapshot.files);
    const headFiles = new Map(headSnapshot.files);

    // Ensure changed supported files and npm manifests are fetched if snapshot was unavailable
    const neededIndividualFiles = prFiles.filter(
      (f) =>
        isSupportedSourceFile(f.filename) ||
        f.filename === 'package.json' ||
        f.filename === 'package-lock.json'
    );

    await Promise.all(
      neededIndividualFiles.slice(0, 20).map(async (f) => {
        if (f.status !== 'removed' && !headFiles.has(f.filename)) {
          const content = await fetchSingleFileContent(
            octokit,
            prMeta.headRepoOwner,
            prMeta.headRepoName,
            f.filename,
            prMeta.headSha
          );
          if (content !== null) headFiles.set(f.filename, content);
        }
        const oldPath = f.previousFilename ?? f.filename;
        if (f.status !== 'added' && !oldFiles.has(oldPath)) {
          const content = await fetchSingleFileContent(
            octokit,
            prMeta.owner,
            prMeta.repo,
            oldPath,
            oldRef
          );
          if (content !== null) oldFiles.set(oldPath, content);
        }
      })
    );

    // Stage 3: AST extraction & changed-function detection
    await updateReportProgress(reportId, 'running', 'ast_extraction', 44);
    const headAsts = new Map<string, FileAstSummary>();
    for (const [filePath, code] of headFiles.entries()) {
      if (!isSupportedSourceFile(filePath)) continue;
      headAsts.set(filePath, extractFileAst(filePath, code));
    }

    const oldAsts = new Map<string, FileAstSummary>();
    for (const [filePath, code] of oldFiles.entries()) {
      if (!isSupportedSourceFile(filePath)) continue;
      oldAsts.set(filePath, extractFileAst(filePath, code));
    }

    const changedFilesSummary: ChangedFileSummary[] = [];
    const allChangedFunctions: ChangedFunctionInfo[] = [];
    const changedFunctionsCountByFile = new Map<string, number>();
    const rawDiffParts: string[] = [];
    let addedSourceLines = 0;
    let deletedSourceLines = 0;

    for (const f of prFiles) {
      const supported = isSupportedSourceFile(f.filename);
      const oldPath = f.previousFilename ?? f.filename;
      const oldCode = oldFiles.get(oldPath) ?? '';
      const newCode = headFiles.get(f.filename) ?? '';

      let effectivePatch = f.patch ?? '';
      let patchSource: ChangedFileSummary['patchSource'] = f.patch ? 'github' : 'missing';

      if (!effectivePatch && (oldCode || newCode)) {
        effectivePatch = computeFallbackPatch(f.filename, oldCode, newCode);
        patchSource = 'snapshot_diff';
      }

      if (effectivePatch) {
        rawDiffParts.push(`--- a/${oldPath}\n+++ b/${f.filename}\n${effectivePatch}`);
      }

      let topLevelNonFunctionChanges = false;
      if (supported) {
        addedSourceLines += f.additions;
        deletedSourceLines += f.deletions;
        const oldFns = oldAsts.get(oldPath)?.functions ?? [];
        const newFns = headAsts.get(f.filename)?.functions ?? [];
        const detected = detectChangedFunctions({
          filePath: f.filename,
          previousFilePath: f.previousFilename,
          oldFunctions: oldFns,
          newFunctions: newFns,
          patch: effectivePatch,
        });
        topLevelNonFunctionChanges = detected.topLevelNonFunctionChanges;
        for (const fn of detected.changedFunctions) {
          allChangedFunctions.push(fn);
        }
        changedFunctionsCountByFile.set(f.filename, detected.changedFunctions.length);
      }

      changedFilesSummary.push({
        filename: f.filename,
        previousFilename: f.previousFilename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        supported,
        patchSource,
        topLevelNonFunctionChanges,
      });
    }

    // Stage 4: Build reverse dependency graphs & multi-source BFS blast radius
    await updateReportProgress(reportId, 'running', 'building_dependency_graph', 58);
    const headFileDepGraph = buildFileDependencyGraph(headAsts);
    const oldFileDepGraph = buildFileDependencyGraph(oldAsts);

    const changedHeadFileIds = prFiles
      .filter((f) => f.status !== 'removed' && headAsts.has(f.filename))
      .map((f) => f.filename);
    const deletedOldFileIds = prFiles
      .filter((f) => f.status === 'removed' && oldAsts.has(f.previousFilename ?? f.filename))
      .map((f) => f.previousFilename ?? f.filename);

    const fileGraph = buildBlastRadiusPayload({
      kind: 'file',
      graph: headFileDepGraph,
      changedIds: changedHeadFileIds,
      oldGraph: oldFileDepGraph,
      deletedIds: deletedOldFileIds,
      maxDisplayedNodes: RESOURCE_LIMITS.maxDisplayedNodes,
      defaultDisplayDepth: 3,
      changedFunctionsCountByFile,
    });

    const { graph: headFnCallGraph, symbolsById: headSymbols } = buildFunctionCallGraph(headAsts);
    const { graph: oldFnCallGraph, symbolsById: oldSymbols } = buildFunctionCallGraph(oldAsts);
    const mergedSymbols = new Map([...oldSymbols.entries(), ...headSymbols.entries()]);

    const changedHeadFnIds = allChangedFunctions
      .filter((fn) => fn.changeType !== 'deleted' && headSymbols.has(fn.id))
      .map((fn) => fn.id);
    const deletedOldFnIds = allChangedFunctions
      .filter((fn) => fn.changeType === 'deleted' && oldSymbols.has(fn.id))
      .map((fn) => fn.id);

    const functionGraph = buildBlastRadiusPayload({
      kind: 'function',
      graph: headFnCallGraph,
      changedIds: changedHeadFnIds,
      oldGraph: oldFnCallGraph,
      deletedIds: deletedOldFnIds,
      maxDisplayedNodes: RESOURCE_LIMITS.maxDisplayedNodes,
      defaultDisplayDepth: 3,
      symbolsById: mergedSymbols,
    });

    // Attach direct/transitive dependent counts onto ChangedFunctionInfo entries
    for (const fn of allChangedFunctions) {
      const targetAdj =
        fn.changeType === 'deleted'
          ? oldFnCallGraph.reverseAdjacency
          : headFnCallGraph.reverseAdjacency;
      fn.directDependents = (targetAdj.get(fn.id) ?? []).length;
      const node = functionGraph.nodes.find((n) => n.id === fn.id);
      fn.transitiveDependents = node
        ? functionGraph.nodes.filter((other) => other.depth >= 1).length
        : fn.directDependents;
    }

    // Stage 5: Deterministic security scanner (old vs new diff)
    await updateReportProgress(reportId, 'running', 'security_scan', 72);
    const staticFindings: SecurityFinding[] = [];
    for (const f of prFiles) {
      if (!isSupportedSourceFile(f.filename) || f.status === 'removed') continue;
      const newCode = headFiles.get(f.filename);
      if (!newCode) continue;
      const oldPath = f.previousFilename ?? f.filename;
      const oldCode = oldFiles.get(oldPath) ?? '';

      const newFileFindings = scanSourceSecurity(f.filename, newCode);
      const oldFileFindings = oldCode ? scanSourceSecurity(oldPath, oldCode) : [];
      const introduced = diffSecurityFindings(oldFileFindings, newFileFindings);
      staticFindings.push(...introduced);
    }

    // Stage 6: OSV dependency vulnerability audit
    await updateReportProgress(reportId, 'running', 'dependency_audit', 82);
    const { audit: dependencyAudit, findings: osvFindings } = await auditNpmDependencies({
      oldPackageJson: oldFiles.get('package.json'),
      newPackageJson: headFiles.get('package.json'),
      oldPackageLock: oldFiles.get('package-lock.json'),
      newPackageLock: headFiles.get('package-lock.json'),
    });

    const allSecurityFindings = [...staticFindings, ...osvFindings];

    // Stage 7: Optional scoped Gemini AI review
    await updateReportProgress(reportId, 'running', 'ai_review', 90);
    const aiContext = buildScopedAiContext({
      changedFunctions: allChangedFunctions,
      rawDiffText: rawDiffParts.join('\n'),
      oldFiles,
      newFiles: headFiles,
      functionGraph,
      symbolsById: mergedSymbols,
      staticFindings,
      maxFunctions: RESOURCE_LIMITS.maxAiFunctions,
    });
    const aiReview = await runScopedGeminiReview(aiContext, aiEnabled);

    // Stage 8: Deterministic Merge Readiness Score
    await updateReportProgress(reportId, 'running', 'calculating_score', 96);
    const directImpactedFiles = fileGraph.nodes.filter((n) => n.depth === 1).length;
    const indirectImpactedFiles = fileGraph.nodes.filter((n) => n.depth >= 2).length;
    const hubFilesImpacted = fileGraph.nodes.filter((n) => n.depth >= 1 && n.isHub).length;

    const readiness = calculateMergeReadinessScore({
      staticSecurityFindings: staticFindings,
      dependencyAudit,
      impactedUnchangedFiles: fileGraph.totalImpactedNodes,
      addedSourceLines,
      deletedSourceLines,
      snapshotAvailable: headSnapshot.available,
    });

    const omissionReasons = new Set<string>([
      ...headSnapshot.omissionReasons,
      ...(changedFilesTruncated
        ? [`PR exceeds ${RESOURCE_LIMITS.maxChangedFiles} changed files; analyzed first ${RESOURCE_LIMITS.maxChangedFiles}.`]
        : []),
    ]);

    const resultPayload: AnalysisResultPayload = {
      pr: {
        owner: prMeta.owner,
        repo: prMeta.repo,
        number: prMeta.pullNumber,
        title: prMeta.title,
        author: prMeta.author,
        url: prMeta.htmlUrl,
        baseRef: prMeta.baseRef,
        headRef: prMeta.headRef,
        baseSha: prMeta.baseSha,
        headSha: prMeta.headSha,
        mergeBaseSha: prMeta.mergeBaseSha,
        additions: prMeta.additions,
        deletions: prMeta.deletions,
        changedFilesCount: prMeta.changedFilesCount,
      },
      readiness,
      changedFiles: changedFilesSummary,
      changedFunctions: allChangedFunctions,
      fileGraph,
      functionGraph,
      securityFindings: allSecurityFindings,
      dependencyAudit,
      aiReview,
      coverage: {
        totalPrFiles: prMeta.changedFilesCount,
        analyzedChangedFiles: prFiles.length,
        analyzedSourceFiles: headAsts.size,
        omittedFilesCount: headSnapshot.omittedCount,
        omissionReasons: Array.from(omissionReasons),
        snapshotAvailable: headSnapshot.available,
        forkedPr: prMeta.forkedPr,
        limitsApplied: {
          maxChangedFiles: RESOURCE_LIMITS.maxChangedFiles,
          maxSourceFiles: RESOURCE_LIMITS.maxSourceFiles,
          maxFileBytes: RESOURCE_LIMITS.maxFileBytes,
          maxDisplayedNodes: RESOURCE_LIMITS.maxDisplayedNodes,
          maxAiFunctions: RESOURCE_LIMITS.maxAiFunctions,
        },
      },
      metrics: {
        impactedUnchangedFiles: fileGraph.totalImpactedNodes,
        directImpactedFiles,
        indirectImpactedFiles,
        hubFilesImpacted,
        analysisDurationMs: Date.now() - startedAt,
      },
      analyzerVersion: ANALYZER_VERSION,
      generatedAt: new Date().toISOString(),
    };

    const isPartial =
      readiness.provisional ||
      changedFilesTruncated ||
      (aiEnabled && aiReview.status === 'unavailable');

    await completeReport({
      reportId,
      status: isPartial ? 'partial' : 'completed',
      readinessScore: readiness.score,
      result: resultPayload,
    });
  } catch (error) {
    console.error(`Analysis job ${reportId} failed:`, error);
    if (error instanceof AnalysisBoundError) {
      await failReport(reportId, error.code, error.message);
    } else {
      await failReport(
        reportId,
        'ANALYSIS_FAILED',
        'An unexpected error occurred while analyzing this pull request.'
      );
    }
  }
}
