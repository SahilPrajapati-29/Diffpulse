import { createTwoFilesPatch } from 'diff';
import type { ChangedFunctionInfo, FunctionSymbol } from '../../types/graph.ts';

export interface LineRange {
  start: number;
  end: number;
}

export interface ParsedPatchRanges {
  addedHeadRanges: LineRange[];
  deletedOldRanges: LineRange[];
  addedLineCount: number;
  deletedLineCount: number;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parses a unified diff patch into head-side added line ranges and old-side deleted line ranges.
 */
export function parseUnifiedPatch(patch: string): ParsedPatchRanges {
  const lines = patch.split(/\r?\n/);
  const addedLines: number[] = [];
  const deletedLines: number[] = [];

  let oldLine = 0;
  let headLine = 0;
  let inHunk = false;

  for (const line of lines) {
    const match = HUNK_HEADER_RE.exec(line);
    if (match) {
      oldLine = Number.parseInt(match[1], 10);
      headLine = Number.parseInt(match[3], 10);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;

    if (line.startsWith('+') && !line.startsWith('+++')) {
      addedLines.push(headLine);
      headLine += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      deletedLines.push(oldLine);
      oldLine += 1;
    } else if (line.startsWith('\\')) {
      // "\ No newline at end of file"
      continue;
    } else {
      oldLine += 1;
      headLine += 1;
    }
  }

  return {
    addedHeadRanges: compactToRanges(addedLines),
    deletedOldRanges: compactToRanges(deletedLines),
    addedLineCount: addedLines.length,
    deletedLineCount: deletedLines.length,
  };
}

function compactToRanges(lineNumbers: number[]): LineRange[] {
  if (lineNumbers.length === 0) return [];
  const sorted = [...lineNumbers].sort((a, b) => a - b);
  const ranges: LineRange[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    if (curr === prev || curr === prev + 1) {
      prev = curr;
    } else {
      ranges.push({ start, end: prev });
      start = curr;
      prev = curr;
    }
  }
  ranges.push({ start, end: prev });
  return ranges;
}

/**
 * Computes a unified diff when GitHub omits the PR patch for a file.
 */
export function computeFallbackPatch(
  filePath: string,
  oldContent: string,
  newContent: string
): string {
  return createTwoFilesPatch(filePath, filePath, oldContent, newContent, '', '', {
    context: 3,
  });
}

/**
 * Overlap = max(functionStart, diffStart) <= min(functionEnd, diffEnd)
 */
export function rangesOverlap(
  fnStart: number,
  fnEnd: number,
  diffStart: number,
  diffEnd: number
): boolean {
  return Math.max(fnStart, diffStart) <= Math.min(fnEnd, diffEnd);
}

function countOverlappingLines(
  fnStart: number,
  fnEnd: number,
  ranges: LineRange[]
): number {
  let count = 0;
  for (const r of ranges) {
    const overlapStart = Math.max(fnStart, r.start);
    const overlapEnd = Math.min(fnEnd, r.end);
    if (overlapStart <= overlapEnd) {
      count += overlapEnd - overlapStart + 1;
    }
  }
  return count;
}

export interface FileChangedFunctionsResult {
  changedFunctions: ChangedFunctionInfo[];
  topLevelNonFunctionChanges: boolean;
}

/**
 * Maps diff hunks onto old and head AST function boundaries to identify added, modified,
 * deleted, and renamed functions, plus non-function top-level changes.
 */
export function detectChangedFunctions(params: {
  filePath: string;
  previousFilePath?: string;
  oldFunctions: FunctionSymbol[];
  newFunctions: FunctionSymbol[];
  patch: string;
}): FileChangedFunctionsResult {
  const { filePath, previousFilePath, oldFunctions, newFunctions, patch } = params;
  const parsed = parseUnifiedPatch(patch);

  const oldByQualified = new Map<string, FunctionSymbol>();
  for (const fn of oldFunctions) {
    oldByQualified.set(fn.qualifiedName, fn);
  }
  const newByQualified = new Map<string, FunctionSymbol>();
  for (const fn of newFunctions) {
    newByQualified.set(fn.qualifiedName, fn);
  }

  const changed: ChangedFunctionInfo[] = [];
  const coveredHeadLines = new Set<number>();
  const coveredOldLines = new Set<number>();

  function markCovered(fnStart: number, fnEnd: number, ranges: LineRange[], target: Set<number>) {
    for (const r of ranges) {
      const s = Math.max(fnStart, r.start);
      const e = Math.min(fnEnd, r.end);
      for (let line = s; line <= e; line++) target.add(line);
    }
  }

  // Added or modified functions in head AST
  for (const fn of newFunctions) {
    const addedOverlap = countOverlappingLines(fn.startLine, fn.endLine, parsed.addedHeadRanges);
    const oldMatch = oldByQualified.get(fn.qualifiedName);
    const deletedOverlap = oldMatch
      ? countOverlappingLines(oldMatch.startLine, oldMatch.endLine, parsed.deletedOldRanges)
      : 0;

    if (addedOverlap > 0) {
      markCovered(fn.startLine, fn.endLine, parsed.addedHeadRanges, coveredHeadLines);
    }
    if (oldMatch && deletedOverlap > 0) {
      markCovered(oldMatch.startLine, oldMatch.endLine, parsed.deletedOldRanges, coveredOldLines);
    }

    if (addedOverlap > 0 || deletedOverlap > 0) {
      const changeType = !oldMatch
        ? 'added'
        : previousFilePath && previousFilePath !== filePath
          ? 'renamed'
          : 'modified';
      changed.push({
        id: fn.id,
        name: fn.name,
        qualifiedName: fn.qualifiedName,
        filePath,
        previousFilePath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        exported: fn.exported,
        signature: fn.signature,
        changeType,
        addedLines: addedOverlap,
        deletedLines: deletedOverlap,
        directDependents: 0,
        transitiveDependents: 0,
      });
    }
  }

  // Deleted functions in old AST
  for (const oldFn of oldFunctions) {
    if (newByQualified.has(oldFn.qualifiedName)) continue;
    const deletedOverlap = countOverlappingLines(
      oldFn.startLine,
      oldFn.endLine,
      parsed.deletedOldRanges
    );
    if (deletedOverlap > 0 || newFunctions.length === 0) {
      markCovered(oldFn.startLine, oldFn.endLine, parsed.deletedOldRanges, coveredOldLines);
      changed.push({
        id: oldFn.id,
        name: oldFn.name,
        qualifiedName: oldFn.qualifiedName,
        filePath: oldFn.filePath,
        previousFilePath: oldFn.filePath,
        startLine: oldFn.startLine,
        endLine: oldFn.endLine,
        exported: oldFn.exported,
        signature: oldFn.signature,
        changeType: 'deleted',
        addedLines: 0,
        deletedLines: Math.max(deletedOverlap, 1),
        directDependents: 0,
        transitiveDependents: 0,
      });
    }
  }

  // Check if any added/deleted lines fell outside all function boundaries (top-level code)
  let topLevelNonFunctionChanges = false;
  for (const r of parsed.addedHeadRanges) {
    for (let l = r.start; l <= r.end; l++) {
      if (!coveredHeadLines.has(l)) {
        topLevelNonFunctionChanges = true;
        break;
      }
    }
    if (topLevelNonFunctionChanges) break;
  }
  if (!topLevelNonFunctionChanges) {
    for (const r of parsed.deletedOldRanges) {
      for (let l = r.start; l <= r.end; l++) {
        if (!coveredOldLines.has(l)) {
          topLevelNonFunctionChanges = true;
          break;
        }
      }
      if (topLevelNonFunctionChanges) break;
    }
  }

  return {
    changedFunctions: changed,
    topLevelNonFunctionChanges,
  };
}
