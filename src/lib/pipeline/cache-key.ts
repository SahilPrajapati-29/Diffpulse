import { createHash } from 'node:crypto';

export interface CacheKeyInput {
  repositoryId: number | string;
  prNumber: number;
  baseSha: string;
  headSha: string;
  mergeBaseSha: string | null;
  analyzerVersion: string;
  aiEnabled: boolean;
  aiModel: string | null;
}

/**
 * Generates a canonical SHA-256 cache key for commit-aware PR report deduplication.
 */
export function buildReportCacheKey(input: CacheKeyInput): string {
  const canonical = JSON.stringify([
    String(input.repositoryId),
    input.prNumber,
    input.baseSha,
    input.headSha,
    input.mergeBaseSha ?? '',
    input.analyzerVersion,
    Boolean(input.aiEnabled),
    input.aiEnabled ? input.aiModel ?? '' : '',
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}
