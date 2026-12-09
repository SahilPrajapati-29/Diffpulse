import path from 'node:path';
import type { FileAstSummary } from './ast.ts';
import type { EdgeConfidence, FunctionSymbol } from '../../types/graph.ts';

export interface DirectedEdge {
  from: string;
  to: string;
  confidence: EdgeConfidence;
}

export interface DependencyGraphData {
  nodes: string[];
  forwardAdjacency: Map<string, string[]>;
  reverseAdjacency: Map<string, string[]>;
  edges: DirectedEdge[];
  unresolvedDynamicImports: Array<{ filePath: string; specifier: string; line: number }>;
}

const RESOLVE_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.mjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];

function normalizePosix(p: string): string {
  return path.posix.normalize(p).replace(/^\/+/, '');
}

/**
 * Resolves a relative or alias import specifier against the set of known repository files.
 */
export function resolveModuleSpecifier(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
  aliasPrefixes: Array<{ prefix: string; target: string }> = [
    { prefix: '@/', target: 'src/' },
    { prefix: '~/', target: 'src/' },
  ]
): string | null {
  let candidateBase: string | null = null;

  if (specifier.startsWith('.')) {
    const dir = path.posix.dirname(fromFile);
    candidateBase = normalizePosix(path.posix.join(dir, specifier));
  } else {
    for (const alias of aliasPrefixes) {
      if (specifier.startsWith(alias.prefix)) {
        const rest = specifier.slice(alias.prefix.length);
        const mapped = normalizePosix(path.posix.join(alias.target, rest));
        if (tryMatchKnownFile(mapped, knownFiles)) {
          return tryMatchKnownFile(mapped, knownFiles);
        }
        // Also try root-level alias '@/' -> ''
        const rootMapped = normalizePosix(rest);
        const rootHit = tryMatchKnownFile(rootMapped, knownFiles);
        if (rootHit) return rootHit;
      }
    }
    return null;
  }

  if (!candidateBase) return null;
  return tryMatchKnownFile(candidateBase, knownFiles);
}

function tryMatchKnownFile(base: string, knownFiles: Set<string>): string | null {
  // Handle TS ESM imports that end with .js/.jsx pointing to .ts/.tsx
  const strippedJs = base.replace(/\.(mjs|cjs|jsx|js)$/i, '');
  const candidates = strippedJs !== base ? [base, strippedJs] : [base];

  for (const c of candidates) {
    for (const ext of RESOLVE_EXTENSIONS) {
      const full = `${c}${ext}`;
      if (knownFiles.has(full)) return full;
    }
  }
  return null;
}

/**
 * Builds the file-level dependency graph (forward: importer -> imported; reverse: dependency -> dependents).
 */
export function buildFileDependencyGraph(
  fileAsts: Map<string, FileAstSummary>
): DependencyGraphData {
  const knownFiles = new Set(fileAsts.keys());
  const forwardAdjacency = new Map<string, string[]>();
  const reverseAdjacency = new Map<string, string[]>();
  const edges: DirectedEdge[] = [];
  const unresolvedDynamicImports: Array<{ filePath: string; specifier: string; line: number }> = [];

  for (const file of knownFiles) {
    forwardAdjacency.set(file, []);
    reverseAdjacency.set(file, []);
  }

  const edgeSeen = new Set<string>();

  for (const [filePath, ast] of fileAsts.entries()) {
    for (const dyn of ast.dynamicImports) {
      unresolvedDynamicImports.push({
        filePath,
        specifier: dyn.specifier,
        line: dyn.line,
      });
    }

    for (const imp of ast.imports) {
      const target = resolveModuleSpecifier(filePath, imp.specifier, knownFiles);
      if (!target || target === filePath) continue;

      const edgeKey = `${filePath}->${target}`;
      if (edgeSeen.has(edgeKey)) continue;
      edgeSeen.add(edgeKey);

      const confidence: EdgeConfidence = imp.kind === 'dynamic' ? 'unknown' : 'medium';
      forwardAdjacency.get(filePath)!.push(target);
      reverseAdjacency.get(target)!.push(filePath);
      edges.push({ from: filePath, to: target, confidence });
    }
  }

  return {
    nodes: Array.from(knownFiles),
    forwardAdjacency,
    reverseAdjacency,
    edges,
    unresolvedDynamicImports,
  };
}

/**
 * Builds a function-level call graph using resolved file imports + symbol lookup (never matching names globally without import or local scope).
 */
export function buildFunctionCallGraph(
  fileAsts: Map<string, FileAstSummary>
): {
  graph: DependencyGraphData;
  symbolsById: Map<string, FunctionSymbol>;
} {
  const knownFiles = new Set(fileAsts.keys());
  const symbolsById = new Map<string, FunctionSymbol>();
  const functionsByFile = new Map<string, FunctionSymbol[]>();

  for (const [filePath, ast] of fileAsts.entries()) {
    functionsByFile.set(filePath, ast.functions);
    for (const fn of ast.functions) {
      symbolsById.set(fn.id, fn);
    }
  }

  const forwardAdjacency = new Map<string, string[]>();
  const reverseAdjacency = new Map<string, string[]>();
  const edges: DirectedEdge[] = [];
  const edgeSeen = new Set<string>();

  for (const id of symbolsById.keys()) {
    forwardAdjacency.set(id, []);
    reverseAdjacency.set(id, []);
  }

  for (const [filePath, ast] of fileAsts.entries()) {
    // Map local symbol names + imported symbol names to target FunctionSymbol IDs
    const scopeNameToSymbolIds = new Map<string, string[]>();

    // Same-file symbols
    for (const localFn of ast.functions) {
      const list = scopeNameToSymbolIds.get(localFn.name) ?? [];
      list.push(localFn.id);
      scopeNameToSymbolIds.set(localFn.name, list);
      if (localFn.qualifiedName !== localFn.name) {
        const qList = scopeNameToSymbolIds.get(localFn.qualifiedName) ?? [];
        qList.push(localFn.id);
        scopeNameToSymbolIds.set(localFn.qualifiedName, qList);
      }
    }

    // Imported exported symbols from resolved files
    for (const imp of ast.imports) {
      const targetFile = resolveModuleSpecifier(filePath, imp.specifier, knownFiles);
      if (!targetFile) continue;
      const targetFns = functionsByFile.get(targetFile) ?? [];
      for (const importedName of imp.importedNames) {
        if (importedName.startsWith('* as ')) {
          const ns = importedName.slice(5);
          for (const tf of targetFns) {
            if (!tf.exported) continue;
            const key = `${ns}.${tf.name}`;
            const list = scopeNameToSymbolIds.get(key) ?? [];
            list.push(tf.id);
            scopeNameToSymbolIds.set(key, list);
          }
        } else {
          for (const tf of targetFns) {
            if (!tf.exported) continue;
            if (tf.name === importedName || tf.name === 'default') {
              const list = scopeNameToSymbolIds.get(importedName) ?? [];
              list.push(tf.id);
              scopeNameToSymbolIds.set(importedName, list);
            }
          }
        }
      }
    }

    // Connect caller -> callee edges
    for (const caller of ast.functions) {
      for (const callExpr of caller.calls) {
        const matchedIds = scopeNameToSymbolIds.get(callExpr);
        if (!matchedIds || matchedIds.length === 0) continue;
        // Avoid guessing if ambiguous (> 2 matches for bare name)
        if (matchedIds.length > 2) continue;

        for (const calleeId of matchedIds) {
          if (calleeId === caller.id) continue;
          const edgeKey = `${caller.id}->${calleeId}`;
          if (edgeSeen.has(edgeKey)) continue;
          edgeSeen.add(edgeKey);

          forwardAdjacency.get(caller.id)!.push(calleeId);
          reverseAdjacency.get(calleeId)!.push(caller.id);
          edges.push({
            from: caller.id,
            to: calleeId,
            confidence: matchedIds.length === 1 ? 'high' : 'medium',
          });
        }
      }
    }
  }

  return {
    graph: {
      nodes: Array.from(symbolsById.keys()),
      forwardAdjacency,
      reverseAdjacency,
      edges,
      unresolvedDynamicImports: [],
    },
    symbolsById,
  };
}
