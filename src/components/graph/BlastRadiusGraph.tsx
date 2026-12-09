import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import { Search, Maximize2, AlertTriangle } from 'lucide-react';
import type { BlastRadiusNode, GraphPayload } from '../../types/graph.ts';
import { CustomNode } from './CustomNode.tsx';
import { layoutBlastRadiusGraph } from './graph-layout.ts';

interface BlastRadiusGraphProps {
  fileGraph: GraphPayload;
  functionGraph: GraphPayload;
}

const nodeTypes = {
  blastNode: CustomNode,
};

function BlastRadiusGraphInner({ fileGraph, functionGraph }: BlastRadiusGraphProps) {
  const [mode, setMode] = useState<'file' | 'function'>('file');
  const [maxDepth, setMaxDepth] = useState<number>(3);
  const [impactFilter, setImpactFilter] = useState<'all' | 'changed' | 'direct' | 'indirect' | 'hub'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { fitView } = useReactFlow();

  const activePayload = mode === 'file' ? fileGraph : functionGraph;

  // Reset selected node when switching mode
  useEffect(() => {
    setSelectedId(activePayload.nodes[0]?.id ?? null);
  }, [mode, activePayload.nodes]);

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const visibleNodes = activePayload.nodes.filter((n) => {
      if (maxDepth !== 99 && n.depth > maxDepth) return false;
      if (impactFilter === 'changed' && n.impactLevel !== 'changed') return false;
      if (impactFilter === 'direct' && n.impactLevel !== 'direct') return false;
      if (impactFilter === 'indirect' && n.impactLevel !== 'indirect') return false;
      if (impactFilter === 'hub' && !n.isHub) return false;
      if (q && !n.label.toLowerCase().includes(q) && !n.filePath.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = activePayload.edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    return {
      nodes: visibleNodes,
      edges: visibleEdges,
    };
  }, [activePayload, maxDepth, impactFilter, searchQuery]);

  const { flowNodes, flowEdges } = useMemo(
    () => layoutBlastRadiusGraph(filteredData.nodes, filteredData.edges, selectedId),
    [filteredData.nodes, filteredData.edges, selectedId]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fitView({ padding: 0.18, duration: 200 });
    }, 60);
    return () => clearTimeout(timer);
  }, [mode, maxDepth, impactFilter, fitView]);

  const selectedNode: BlastRadiusNode | null = useMemo(
    () => activePayload.nodes.find((n) => n.id === selectedId) ?? null,
    [activePayload.nodes, selectedId]
  );

  const selectedDependents = useMemo(() => {
    if (!selectedNode) return [];
    const targetIds = activePayload.edges
      .filter((e) => e.source === selectedNode.id)
      .map((e) => e.target);
    return activePayload.nodes.filter((n) => targetIds.includes(n.id));
  }, [activePayload, selectedNode]);

  const selectedUpstream = useMemo(() => {
    if (!selectedNode) return [];
    const sourceIds = activePayload.edges
      .filter((e) => e.target === selectedNode.id)
      .map((e) => e.source);
    return activePayload.nodes.filter((n) => sourceIds.includes(n.id));
  }, [activePayload, selectedNode]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1D2B36] bg-[#101A21] p-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* File vs Function Mode Switch */}
          <div
            role="group"
            aria-label="Graph granularity"
            className="inline-flex rounded-md border border-[#243644] bg-[#0B1217] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'file'
                  ? 'bg-[#192833] text-teal-300'
                  : 'text-[#8DA2B2] hover:text-[#E6EDF3]'
              }`}
            >
              File Graph ({fileGraph.nodes.length})
            </button>
            <button
              type="button"
              onClick={() => setMode('function')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'function'
                  ? 'bg-[#192833] text-teal-300'
                  : 'text-[#8DA2B2] hover:text-[#E6EDF3]'
              }`}
            >
              Function Graph ({functionGraph.nodes.length})
            </button>
          </div>

          {/* Depth Control */}
          <label className="inline-flex items-center gap-2 text-xs text-[#9FB1BE]">
            <span>Depth</span>
            <select
              aria-label="Maximum graph display depth"
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value))}
              className="rounded-md border border-[#243644] bg-[#0B1217] px-2.5 py-1.5 text-xs text-[#E6EDF3] focus:border-teal-400 focus:outline-none"
            >
              <option value={1}>1 (Direct)</option>
              <option value={2}>2 hops</option>
              <option value={3}>3 hops (Default)</option>
              <option value={99}>All ({activePayload.maxObservedDepth})</option>
            </select>
          </label>

          {/* Impact Filter */}
          <div
            role="group"
            aria-label="Filter nodes by impact level"
            className="inline-flex rounded-md border border-[#243644] bg-[#0B1217] p-0.5"
          >
            {(
              [
                ['all', 'All'],
                ['changed', 'Changed'],
                ['direct', 'Direct'],
                ['indirect', 'Indirect'],
                ['hub', 'Hubs'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setImpactFilter(val)}
                className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  impactFilter === val
                    ? 'bg-[#192833] text-[#E6EDF3]'
                    : 'text-[#8DA2B2] hover:text-[#E6EDF3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Search & Fit View */}
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6F8494]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter file or symbol..."
              aria-label="Filter graph nodes"
              className="w-48 rounded-md border border-[#243644] bg-[#0B1217] py-1.5 pl-8 pr-3 text-xs text-[#E6EDF3] placeholder-[#657989] focus:border-teal-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.18, duration: 200 })}
            aria-label="Fit graph to view"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#243644] bg-[#0B1217] px-2.5 py-1.5 text-xs text-[#9FB1BE] hover:text-[#E6EDF3]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit
          </button>
        </div>
      </div>

      {/* Truncation / Coverage Disclosure */}
      {activePayload.truncated && (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Graph display is capped at {activePayload.displayedNodesCount} nodes for readability. Total impacted nodes within analyzed coverage: {activePayload.totalImpactedNodes}.
          </span>
        </div>
      )}

      {/* Main Split: Interactive Canvas + Node Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          data-testid="blast-radius-canvas"
          className="relative h-[540px] rounded-lg border border-[#1D2B36] bg-[#0A1015] lg:col-span-8 overflow-hidden"
        >
          {filteredData.nodes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <p className="text-sm font-medium text-[#C3D1DC]">
                No {mode} nodes match your current filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setImpactFilter('all');
                  setSearchQuery('');
                  setMaxDepth(99);
                }}
                className="mt-3 rounded-md border border-[#243644] bg-[#111B22] px-3 py-1.5 text-xs font-medium text-teal-300 hover:border-teal-400"
              >
                Reset graph filters
              </button>
            </div>
          ) : (
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              onNodeClick={(_e, node) => setSelectedId(node.id)}
              fitView
              fitViewOptions={{ padding: 0.24, maxZoom: 0.92 }}
              minZoom={0.25}
              maxZoom={1.75}
            >
              <Background color="#1D2B36" gap={22} size={1} />
              <Controls showInteractive={false} />
              <MiniMap
                nodeColor={(n) => {
                  const impact = (n.data as unknown as BlastRadiusNode)?.impactLevel;
                  if (impact === 'changed') return '#F87171';
                  if (impact === 'direct') return '#FBBF24';
                  return '#38BDF8';
                }}
                maskColor="rgba(11, 18, 23, 0.72)"
              />
            </ReactFlow>
          )}
        </div>

        {/* Node Inspector Details Panel */}
        <aside
          aria-label="Selected node details"
          className="flex flex-col rounded-lg border border-[#1D2B36] bg-[#101A21] p-4 lg:col-span-4"
        >
          <div className="border-b border-[#1D2B36] pb-3">
            <h3 className="font-display text-sm font-semibold text-[#E6EDF3]">
              Node Inspector
            </h3>
            <p className="mt-0.5 text-xs text-[#7B90A0]">
              Click any node to trace downstream dependents and hub risk.
            </p>
          </div>

          {selectedNode ? (
            <div className="mt-4 flex-1 space-y-4 overflow-y-auto text-xs">
              <div>
                <div className="font-mono text-sm font-semibold text-[#E6EDF3] break-all">
                  {selectedNode.label}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-[#7B90A0] break-all">
                  {selectedNode.filePath}
                </div>
              </div>

              {selectedNode.signature && (
                <div className="rounded-md border border-[#1E2E3A] bg-[#0B1217] p-2.5 font-mono text-[11px] text-teal-200 break-all">
                  {selectedNode.signature}
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 border-y border-[#1D2B36] py-3 font-mono tabular-nums">
                <div>
                  <dt className="text-[11px] font-sans text-[#7B90A0]">Impact Depth</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#E6EDF3]">
                    {selectedNode.depth === 0
                      ? '0 (Changed)'
                      : selectedNode.depth === 1
                        ? '1 (Direct)'
                        : `${selectedNode.depth} (Indirect)`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-[#7B90A0]">Hub Score</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#E6EDF3]">
                    {(selectedNode.hubScore * 100).toFixed(1)}%
                    {selectedNode.isHub && (
                      <span className="ml-1.5 text-[11px] font-sans text-amber-300">
                        Top 10% Hub
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-[#7B90A0]">Direct Dependents</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#E6EDF3]">
                    {selectedNode.directDependents}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-sans text-[#7B90A0]">Graph Coverage</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-[#E6EDF3]">
                    {activePayload.totalAnalyzedNodes} analyzed
                  </dd>
                </div>
              </dl>

              <div>
                <h4 className="font-semibold text-[#C3D1DC]">
                  Affected Downstream ({selectedDependents.length})
                </h4>
                {selectedDependents.length === 0 ? (
                  <p className="mt-1.5 text-[#7B90A0]">
                    No downstream dependents within analyzed repository files.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {selectedDependents.map((dep) => (
                      <li key={dep.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(dep.id)}
                          className="flex w-full items-center justify-between rounded border border-[#1D2B36] bg-[#0C141A] px-2.5 py-1.5 text-left font-mono text-[11px] text-[#D0DCE4] hover:border-teal-500/60"
                        >
                          <span className="truncate">{dep.label}</span>
                          <span className="ml-2 shrink-0 text-[#7B90A0]">D{dep.depth}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h4 className="font-semibold text-[#C3D1DC]">
                  Triggered By Upstream ({selectedUpstream.length})
                </h4>
                {selectedUpstream.length === 0 ? (
                  <p className="mt-1.5 text-[#7B90A0]">Root changed source in this PR.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {selectedUpstream.map((up) => (
                      <li key={up.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(up.id)}
                          className="flex w-full items-center justify-between rounded border border-[#1D2B36] bg-[#0C141A] px-2.5 py-1.5 text-left font-mono text-[11px] text-[#D0DCE4] hover:border-teal-500/60"
                        >
                          <span className="truncate">{up.label}</span>
                          <span className="ml-2 shrink-0 text-[#7B90A0]">D{up.depth}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-[#7B90A0]">
              Select a node in the graph to inspect its impact details.
            </p>
          )}
        </aside>
      </div>

      {/* Legend & Unresolved Dynamic Imports Disclosure */}
      <div className="flex flex-col gap-3 rounded-lg border border-[#1D2B36] bg-[#0D161C] px-4 py-3 text-xs text-[#8DA2B2] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span>
            <strong className="text-red-300">Changed (D0)</strong> — Modified in PR
          </span>
          <span>
            <strong className="text-amber-300">Direct (D1)</strong> — Immediate consumer
          </span>
          <span>
            <strong className="text-sky-300">Indirect (D2+)</strong> — Transitive consumer
          </span>
          <span>
            Showing <strong className="font-mono text-[#E6EDF3]">{filteredData.nodes.length}</strong> of{' '}
            <strong className="font-mono text-[#E6EDF3]">{activePayload.totalAnalyzedNodes}</strong> analyzed nodes
          </span>
        </div>
        <span className="text-[11px] text-[#7B90A0]">
          Static reachability indicates potential impact, not proven runtime breakage.
        </span>
      </div>

      {activePayload.unresolvedDynamicImports.length > 0 && (
        <div className="rounded-lg border border-[#243644] bg-[#101A21] p-4">
          <h4 className="text-xs font-semibold text-amber-300">
            Unresolved Dynamic Imports ({activePayload.unresolvedDynamicImports.length})
          </h4>
          <p className="mt-1 text-xs text-[#8DA2B2]">
            Dynamic imports cannot be resolved statically; downstream modules loaded through these expressions may not appear in the graph.
          </p>
          <ul className="mt-2.5 space-y-1 font-mono text-xs text-[#C3D1DC]">
            {activePayload.unresolvedDynamicImports.slice(0, 8).map((u, i) => (
              <li key={`${u.filePath}-${u.line}-${i}`}>
                {u.filePath}:{u.line} — <span className="text-amber-200">{u.specifier}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function BlastRadiusGraph(props: BlastRadiusGraphProps) {
  return (
    <ReactFlowProvider>
      <BlastRadiusGraphInner {...props} />
    </ReactFlowProvider>
  );
}
