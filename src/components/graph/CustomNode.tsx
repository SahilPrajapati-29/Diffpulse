import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { BlastRadiusNode } from '../../types/graph.ts';

type CustomNodeData = BlastRadiusNode & { isSelected?: boolean };

export function CustomNode({ data }: NodeProps) {
  const node = data as unknown as CustomNodeData;

  const borderClass =
    node.impactLevel === 'changed'
      ? 'border-red-400/80 bg-[#231518]'
      : node.impactLevel === 'direct'
        ? 'border-amber-400/75 bg-[#201B12]'
        : 'border-sky-400/60 bg-[#111D26]';

  const roleColor =
    node.impactLevel === 'changed'
      ? 'text-red-300'
      : node.impactLevel === 'direct'
        ? 'text-amber-300'
        : 'text-sky-300';

  const roleText =
    node.impactLevel === 'changed'
      ? 'Changed'
      : node.impactLevel === 'direct'
        ? 'Direct (D1)'
        : `Indirect (D${node.depth})`;

  return (
    <div
      className={`w-[220px] rounded-lg border px-3 py-2.5 text-left transition-shadow ${borderClass} ${
        node.isSelected ? 'ring-2 ring-teal-400 ring-offset-2 ring-offset-[#0B1217]' : ''
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2 !w-2 !border-0 !bg-[#526B7D]"
      />
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
        <span className={`font-semibold ${roleColor}`}>{roleText}</span>
        <span className="text-[#8DA2B2]">
          {node.isHub ? 'Hub · ' : ''}
          {node.directDependents} dep{node.directDependents === 1 ? '' : 's'}
        </span>
      </div>
      <div
        className="mt-1 truncate font-mono text-xs font-semibold text-[#E6EDF3]"
        title={node.id}
      >
        {node.label}
      </div>
      <div className="mt-0.5 truncate text-[11px] text-[#7B90A0]" title={node.filePath}>
        {node.filePath}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border-0 !bg-[#526B7D]"
      />
    </div>
  );
}
