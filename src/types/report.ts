import type { SecurityFinding, DependencyAuditResult } from './finding.ts';
import type { ChangedFunctionInfo, GraphPayload } from './graph.ts';

export type ReportStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed';

export type WorkflowStage =
  | 'queued'
  | 'fetching_pr'
  | 'fetching_snapshots'
  | 'ast_extraction'
  | 'building_dependency_graph'
  | 'security_scan'
  | 'dependency_audit'
  | 'ai_review'
  | 'calculating_score'
  | 'completed'
  | 'failed';

export interface ChangedFileSummary {
  filename: string;
  previousFilename?: string;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed';
  additions: number;
  deletions: number;
  supported: boolean;
  patchSource: 'github' | 'snapshot_diff' | 'missing';
  topLevelNonFunctionChanges: boolean;
}

export interface ScoreFactorBreakdown {
  security: { value: number; weight: number; weighted: number; detail: string };
  blastRadius: { value: number; weight: number; weighted: number; detail: string };
  dependencyRisk: { value: number; weight: number; weighted: number; detail: string };
  complexity: { value: number; weight: number; weighted: number; detail: string };
}

export interface ReadinessScoreResult {
  score: number | null;
  interpretation:
    | 'Lower detected risk'
    | 'Manual review recommended'
    | 'High-risk changes'
    | 'Critical review required'
    | 'Provisional — incomplete scan';
  riskValue: number;
  cappedByCritical: boolean;
  provisional: boolean;
  provisionalReasons: string[];
  methodologyVersion: string;
  breakdown: ScoreFactorBreakdown;
}

export interface AiFinding {
  functionId: string;
  filePath: string;
  line: number;
  severity: 'high' | 'medium' | 'low';
  confidence: 'high' | 'medium' | 'low';
  title: string;
  explanation: string;
  recommendation: string;
  verifiedAgainstContext: boolean;
}

export interface SuggestedTest {
  functionId: string;
  testName: string;
  scenario: string;
  expectedResult: string;
}

export interface AiReviewResult {
  status: 'completed' | 'disabled' | 'unavailable' | 'no_eligible_functions';
  model: string | null;
  message: string;
  summary: string | null;
  findings: AiFinding[];
  suggestedTests: SuggestedTest[];
  reviewedFunctionsCount: number;
  tokenTelemetry: {
    estimatedRawDiffTokens: number;
    estimatedScopedTokens: number;
    actualInputTokens: number | null;
    actualOutputTokens: number | null;
    reductionPercent: number | null;
  };
}

export interface ScanCoverage {
  totalPrFiles: number;
  analyzedChangedFiles: number;
  analyzedSourceFiles: number;
  omittedFilesCount: number;
  omissionReasons: string[];
  snapshotAvailable: boolean;
  forkedPr: boolean;
  limitsApplied: {
    maxChangedFiles: number;
    maxSourceFiles: number;
    maxFileBytes: number;
    maxDisplayedNodes: number;
    maxAiFunctions: number;
  };
}

export interface AnalysisResultPayload {
  isDemo?: boolean;
  pr: {
    owner: string;
    repo: string;
    number: number;
    title: string;
    author: string;
    url: string;
    baseRef: string;
    headRef: string;
    baseSha: string;
    headSha: string;
    mergeBaseSha: string | null;
    additions: number;
    deletions: number;
    changedFilesCount: number;
  };
  readiness: ReadinessScoreResult;
  changedFiles: ChangedFileSummary[];
  changedFunctions: ChangedFunctionInfo[];
  fileGraph: GraphPayload;
  functionGraph: GraphPayload;
  securityFindings: SecurityFinding[];
  dependencyAudit: DependencyAuditResult;
  aiReview: AiReviewResult;
  coverage: ScanCoverage;
  metrics: {
    impactedUnchangedFiles: number;
    directImpactedFiles: number;
    indirectImpactedFiles: number;
    hubFilesImpacted: number;
    analysisDurationMs: number;
  };
  analyzerVersion: string;
  generatedAt: string;
}

export interface ReportRecordResponse {
  id: string;
  prUrl: string;
  prTitle: string | null;
  prNumber: number;
  owner: string;
  repo: string;
  headSha: string;
  baseSha: string;
  status: ReportStatus;
  currentStage: WorkflowStage | null;
  progress: number;
  readinessScore: number | null;
  aiEnabled: boolean;
  aiModel: string | null;
  cached?: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  result: AnalysisResultPayload | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  canDelete?: boolean;
}
