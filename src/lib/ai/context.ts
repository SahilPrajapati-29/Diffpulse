import type { SecurityFinding } from '../../types/finding.ts';
import type { ChangedFunctionInfo, FunctionSymbol, GraphPayload } from '../../types/graph.ts';
import { redactSecrets } from '../security/secrets.ts';

export interface ScopedFunctionContext {
  functionId: string;
  filePath: string;
  qualifiedName: string;
  startLine: number;
  endLine: number;
  changeType: ChangedFunctionInfo['changeType'];
  exported: boolean;
  signature: string;
  oldCodeSnippet: string | null;
  newCodeSnippet: string | null;
  immediateCallers: string[];
  immediateCallees: string[];
  blastRadiusDirectDependents: number;
  relatedStaticFindings: Array<{ ruleId: string; severity: string; line: number; title: string }>;
}

export interface BuiltAiContext {
  selectedFunctions: ScopedFunctionContext[];
  estimatedRawDiffTokens: number;
  estimatedScopedTokens: number;
  contextJson: string;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function sliceLines(source: string | undefined, startLine: number, endLine: number): string | null {
  if (!source) return null;
  const lines = source.split(/\r?\n/);
  const s = Math.max(0, startLine - 1);
  const e = Math.min(lines.length, Math.min(endLine, startLine + 80));
  const snippet = lines.slice(s, e).join('\n');
  return redactSecrets(snippet);
}

/**
 * Ranks changed functions by change size, dependent count, export status, and security relevance,
 * then builds a strictly sanitized, token-bounded AST context payload (max 10 functions).
 */
export function buildScopedAiContext(params: {
  changedFunctions: ChangedFunctionInfo[];
  rawDiffText: string;
  oldFiles: Map<string, string>;
  newFiles: Map<string, string>;
  functionGraph: GraphPayload;
  symbolsById: Map<string, FunctionSymbol>;
  staticFindings: SecurityFinding[];
  maxFunctions?: number;
  maxTokenBudget?: number;
}): BuiltAiContext {
  const {
    changedFunctions,
    rawDiffText,
    oldFiles,
    newFiles,
    functionGraph,
    symbolsById,
    staticFindings,
    maxFunctions = 10,
    maxTokenBudget = 8000,
  } = params;

  const estimatedRawDiffTokens = estimateTokens(rawDiffText);

  const ranked = [...changedFunctions].sort((a, b) => {
    const secA = staticFindings.some(
      (f) => f.filePath === a.filePath && f.line >= a.startLine && f.line <= a.endLine
    )
      ? 25
      : 0;
    const secB = staticFindings.some(
      (f) => f.filePath === b.filePath && f.line >= b.startLine && f.line <= b.endLine
    )
      ? 25
      : 0;
    const scoreA =
      a.directDependents * 10 +
      (a.exported ? 12 : 0) +
      Math.min(30, a.addedLines + a.deletedLines) +
      secA;
    const scoreB =
      b.directDependents * 10 +
      (b.exported ? 12 : 0) +
      Math.min(30, b.addedLines + b.deletedLines) +
      secB;
    return scoreB - scoreA || a.id.localeCompare(b.id);
  });

  const selected: ScopedFunctionContext[] = [];
  let runningTokens = 300; // prompt overhead

  for (const fn of ranked) {
    if (selected.length >= maxFunctions) break;

    const callers = functionGraph.edges
      .filter((e) => e.source === fn.id)
      .slice(0, 6)
      .map((e) => {
        const sym = symbolsById.get(e.target);
        return sym ? `${sym.filePath}::${sym.signature}` : e.target;
      });

    const callees = functionGraph.edges
      .filter((e) => e.target === fn.id)
      .slice(0, 6)
      .map((e) => {
        const sym = symbolsById.get(e.source);
        return sym ? `${sym.filePath}::${sym.signature}` : e.source;
      });

    const relatedFindings = staticFindings
      .filter(
        (f) => f.filePath === fn.filePath && f.line >= fn.startLine && f.line <= fn.endLine
      )
      .map((f) => ({
        ruleId: f.ruleId,
        severity: f.severity,
        line: f.line,
        title: f.title,
      }));

    const item: ScopedFunctionContext = {
      functionId: fn.id,
      filePath: fn.filePath,
      qualifiedName: fn.qualifiedName,
      startLine: fn.startLine,
      endLine: fn.endLine,
      changeType: fn.changeType,
      exported: fn.exported,
      signature: fn.signature,
      oldCodeSnippet:
        fn.changeType === 'added'
          ? null
          : sliceLines(oldFiles.get(fn.previousFilePath ?? fn.filePath), fn.startLine, fn.endLine),
      newCodeSnippet:
        fn.changeType === 'deleted'
          ? null
          : sliceLines(newFiles.get(fn.filePath), fn.startLine, fn.endLine),
      immediateCallers: callers,
      immediateCallees: callees,
      blastRadiusDirectDependents: fn.directDependents,
      relatedStaticFindings: relatedFindings,
    };

    const itemTokens = estimateTokens(JSON.stringify(item));
    if (selected.length > 0 && runningTokens + itemTokens > maxTokenBudget) {
      break;
    }

    selected.push(item);
    runningTokens += itemTokens;
  }

  const contextJson = JSON.stringify({ functions: selected }, null, 2);
  return {
    selectedFunctions: selected,
    estimatedRawDiffTokens,
    estimatedScopedTokens: estimateTokens(contextJson),
    contextJson,
  };
}
