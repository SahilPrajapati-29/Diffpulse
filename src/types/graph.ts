export type EdgeConfidence = 'high' | 'medium' | 'unknown';

export interface FunctionSymbol {
  id: string;
  name: string;
  qualifiedName: string;
  filePath: string;
  startLine: number;
  endLine: number;
  exported: boolean;
  signature: string;
  calls: string[];
}

export interface ChangedFunctionInfo {
  id: string;
  name: string;
  qualifiedName: string;
  filePath: string;
  previousFilePath?: string;
  startLine: number;
  endLine: number;
  exported: boolean;
  signature: string;
  changeType: 'added' | 'modified' | 'deleted' | 'renamed';
  addedLines: number;
  deletedLines: number;
  directDependents: number;
  transitiveDependents: number;
}

export interface BlastRadiusNode {
  id: string;
  label: string;
  filePath: string;
  kind: 'file' | 'function';
  depth: number; // 0 = changed, 1 = direct, 2+ = indirect
  impactLevel: 'changed' | 'direct' | 'indirect';
  directDependents: number;
  hubScore: number;
  isHub: boolean;
  changedFunctionsCount?: number;
  exported?: boolean;
  signature?: string;
  changeType?: 'added' | 'modified' | 'deleted' | 'renamed';
  fromOldGraph?: boolean;
}

export interface BlastRadiusEdge {
  id: string;
  source: string;
  target: string;
  confidence: EdgeConfidence;
  label?: string;
}

export interface GraphPayload {
  nodes: BlastRadiusNode[];
  edges: BlastRadiusEdge[];
  totalAnalyzedNodes: number;
  totalImpactedNodes: number; // unbounded within analyzed graph (depth >= 1)
  displayedNodesCount: number;
  truncated: boolean;
  defaultDisplayDepth: number;
  maxObservedDepth: number;
  unresolvedDynamicImports: Array<{
    filePath: string;
    specifier: string;
    line: number;
  }>;
}
