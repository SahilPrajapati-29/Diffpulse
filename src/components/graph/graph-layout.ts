import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import type { BlastRadiusEdge, BlastRadiusNode } from '../../types/graph.ts';

const NODE_WIDTH = 220;
const NODE_HEIGHT = 76;

export function layoutBlastRadiusGraph(
  nodes: BlastRadiusNode[],
  edges: BlastRadiusEdge[],
  selectedNodeId: string | null
): { flowNodes: Node[]; flowEdges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'TB',
    nodesep: 42,
    ranksep: 68,
    marginx: 24,
    marginy: 24,
  });

  for (const n of nodes) {
    g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target);
  }

  dagre.layout(g);

  const flowNodes: Node[] = nodes.map((n) => {
    const pos = g.node(n.id) ?? { x: 0, y: 0 };
    return {
      id: n.id,
      type: 'blastNode',
      position: {
        x: pos.x - NODE_WIDTH / 2,
        y: pos.y - NODE_HEIGHT / 2,
      },
      data: {
        ...n,
        isSelected: n.id === selectedNodeId,
      },
      selected: n.id === selectedNodeId,
    };
  });

  const flowEdges: Edge[] = edges.map((e) => {
    const isConnectedToSelection =
      selectedNodeId !== null && (e.source === selectedNodeId || e.target === selectedNodeId);
    const stroke =
      e.confidence === 'unknown'
        ? '#F59E0B'
        : isConnectedToSelection
          ? '#2DD4BF'
          : '#3B5263';

    return {
      id: e.id,
      source: e.source,
      target: e.target,
      animated: isConnectedToSelection,
      style: {
        stroke,
        strokeWidth: isConnectedToSelection ? 2.2 : 1.5,
        strokeDasharray: e.confidence === 'unknown' ? '5 4' : undefined,
      },
    };
  });

  return { flowNodes, flowEdges };
}
