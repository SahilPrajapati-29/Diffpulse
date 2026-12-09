import type {
  BlastRadiusEdge,
  BlastRadiusNode,
  EdgeConfidence,
  FunctionSymbol,
  GraphPayload,
} from '../../types/graph.ts';
import type { DependencyGraphData } from './dependencies.ts';

/**
 * Multi-source breadth-first search on a reverse dependency graph.
 * O(V + E) time, O(V) traversal memory. Prevents cycles via visited Map.
 * Depth 0 = changed node; Depth 1 = direct dependent; Depth 2+ = indirect dependent.
 */
export function calculateBlastRadius(
  reverseGraph: Map<string, string[]>,
  changedNodes: string[],
  maxDepth = Number.POSITIVE_INFINITY
): Map<string, number> {
  const visited = new Map<string, number>();
  const queue: string[] = [];

  for (const node of changedNodes) {
    if (!visited.has(node)) {
      visited.set(node, 0);
      queue.push(node);
    }
  }

  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    const depth = visited.get(current)!;
    if (depth >= maxDepth) continue;

    const dependents = reverseGraph.get(current) ?? [];
    for (const dependent of dependents) {
      if (visited.has(dependent)) continue;
      visited.set(dependent, depth + 1);
      queue.push(dependent);
    }
  }

  return visited;
}

/**
 * Hub score(v) = direct dependents(v) / max(1, N - 1)
 * Flags nodes in the top 10% by direct dependent count (with at least 2 dependents).
 */
export function computeHubMetrics(
  reverseGraph: Map<string, string[]>,
  totalNodes: number
): Map<string, { directDependents: number; hubScore: number; isHub: boolean }> {
  const denominator = Math.max(1, totalNodes - 1);
  const counts: Array<{ id: string; count: number }> = [];

  for (const [node, dependents] of reverseGraph.entries()) {
    counts.push({ id: node, count: dependents.length });
  }

  counts.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  const top10Index = Math.max(0, Math.ceil(counts.length * 0.1) - 1);
  const threshold = counts.length > 0 ? Math.max(2, counts[top10Index].count) : 2;

  const result = new Map<
    string,
    { directDependents: number; hubScore: number; isHub: boolean }
  >();

  for (const { id, count } of counts) {
    result.set(id, {
      directDependents: count,
      hubScore: Number((count / denominator).toFixed(4)),
      isHub: count >= threshold && count >= 2,
    });
  }

  return result;
}

export function buildBlastRadiusPayload(params: {
  kind: 'file' | 'function';
  graph: DependencyGraphData;
  changedIds: string[];
  oldGraph?: DependencyGraphData;
  deletedIds?: string[];
  maxDisplayedNodes?: number;
  defaultDisplayDepth?: number;
  symbolsById?: Map<string, FunctionSymbol>;
  changedFunctionsCountByFile?: Map<string, number>;
}): GraphPayload {
  const {
    kind,
    graph,
    changedIds,
    oldGraph,
    deletedIds = [],
    maxDisplayedNodes = 150,
    defaultDisplayDepth = 3,
    symbolsById,
    changedFunctionsCountByFile,
  } = params;

  // Unbounded BFS within bounded analyzed graph for accurate impact counts
  const newVisited = calculateBlastRadius(
    graph.reverseAdjacency,
    changedIds,
    Number.POSITIVE_INFINITY
  );

  // Also include old-graph dependents for deleted symbols/files
  const fromOldOnly = new Set<string>();
  if (oldGraph && deletedIds.length > 0) {
    const oldVisited = calculateBlastRadius(
      oldGraph.reverseAdjacency,
      deletedIds,
      Number.POSITIVE_INFINITY
    );
    for (const [nodeId, depth] of oldVisited.entries()) {
      const existing = newVisited.get(nodeId);
      if (existing === undefined || depth < existing) {
        newVisited.set(nodeId, depth);
        if (!graph.reverseAdjacency.has(nodeId)) {
          fromOldOnly.add(nodeId);
        }
      }
    }
  }

  const hubMetrics = computeHubMetrics(graph.reverseAdjacency, graph.nodes.length);

  let maxObservedDepth = 0;
  let totalImpactedNodes = 0;
  for (const depth of newVisited.values()) {
    if (depth > maxObservedDepth) maxObservedDepth = depth;
    if (depth >= 1) totalImpactedNodes += 1;
  }

  // Sort nodes so changed (depth 0), direct (depth 1), hubs, and closer nodes take priority under truncation
  const sortedNodeIds = Array.from(newVisited.entries())
    .sort((a, b) => {
      if (a[1] !== b[1]) return a[1] - b[1];
      const hubA = hubMetrics.get(a[0])?.directDependents ?? 0;
      const hubB = hubMetrics.get(b[0])?.directDependents ?? 0;
      if (hubA !== hubB) return hubB - hubA;
      return a[0].localeCompare(b[0]);
    })
    .map(([id]) => id);

  const truncated = sortedNodeIds.length > maxDisplayedNodes;
  const keptIds = new Set(sortedNodeIds.slice(0, maxDisplayedNodes));

  const nodes: BlastRadiusNode[] = [];
  for (const id of keptIds) {
    const depth = newVisited.get(id)!;
    const hub = hubMetrics.get(id) ?? { directDependents: 0, hubScore: 0, isHub: false };
    const sym = symbolsById?.get(id);
    const label =
      kind === 'function'
        ? sym?.qualifiedName ?? id.split('::')[1] ?? id
        : id.split('/').pop() ?? id;

    nodes.push({
      id,
      label,
      filePath: sym?.filePath ?? id.split('::')[0],
      kind,
      depth,
      impactLevel: depth === 0 ? 'changed' : depth === 1 ? 'direct' : 'indirect',
      directDependents: hub.directDependents,
      hubScore: hub.hubScore,
      isHub: hub.isHub,
      changedFunctionsCount:
        kind === 'file' ? changedFunctionsCountByFile?.get(id) ?? 0 : undefined,
      exported: sym?.exported,
      signature: sym?.signature,
      fromOldGraph: fromOldOnly.has(id) || undefined,
    });
  }

  // Build reverse-direction impact edges (source = dependency/changed -> target = dependent)
  const edgeConfidenceMap = new Map<string, EdgeConfidence>();
  for (const e of graph.edges) {
    edgeConfidenceMap.set(`${e.to}->${e.from}`, e.confidence);
  }
  if (oldGraph) {
    for (const e of oldGraph.edges) {
      if (!edgeConfidenceMap.has(`${e.to}->${e.from}`)) {
        edgeConfidenceMap.set(`${e.to}->${e.from}`, e.confidence);
      }
    }
  }

  const edges: BlastRadiusEdge[] = [];
  const edgeSeen = new Set<string>();

  const addReverseEdgesFrom = (adj: Map<string, string[]>) => {
    for (const sourceId of keptIds) {
      const dependents = adj.get(sourceId) ?? [];
      for (const targetId of dependents) {
        if (!keptIds.has(targetId) || sourceId === targetId) continue;
        const key = `${sourceId}->${targetId}`;
        if (edgeSeen.has(key)) continue;
        edgeSeen.add(key);
        edges.push({
          id: `e:${sourceId}->${targetId}`,
          source: sourceId,
          target: targetId,
          confidence: edgeConfidenceMap.get(key) ?? (kind === 'function' ? 'high' : 'medium'),
        });
      }
    }
  };

  addReverseEdgesFrom(graph.reverseAdjacency);
  if (oldGraph) {
    addReverseEdgesFrom(oldGraph.reverseAdjacency);
  }

  return {
    nodes,
    edges,
    totalAnalyzedNodes: graph.nodes.length,
    totalImpactedNodes,
    displayedNodesCount: nodes.length,
    truncated,
    defaultDisplayDepth,
    maxObservedDepth,
    unresolvedDynamicImports: graph.unresolvedDynamicImports,
  };
}
