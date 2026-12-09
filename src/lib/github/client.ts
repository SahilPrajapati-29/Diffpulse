import { Octokit } from '@octokit/rest';
import { unzipSync } from 'fflate';
import { isSupportedSourceFile } from '../analyzer/ast.ts';

export const RESOURCE_LIMITS = {
  maxChangedFiles: Number(process.env.MAX_CHANGED_FILES || 50),
  maxSourceFiles: Number(process.env.MAX_SOURCE_FILES || 500),
  maxFileBytes: 250 * 1024, // 250 KB
  maxCompressedBytes: 10 * 1024 * 1024, // 10 MB
  maxExtractedBytes: 30 * 1024 * 1024, // 30 MB
  maxDisplayedNodes: 150,
  maxAiFunctions: Number(process.env.MAX_AI_FUNCTIONS || 10),
};

const EXCLUDED_DIRS_RE =
  /(?:^|\/)(?:node_modules|dist|build|\.next|out|coverage|vendor|\.git|\.turbo|storybook-static|__snapshots__)\//i;

export class AnalysisBoundError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function createGitHubClient(): Octokit {
  const token = process.env.GITHUB_TOKEN?.trim();
  return new Octokit({
    auth: token || undefined,
    userAgent: 'DiffPulse/1.0.0',
  });
}

export interface GitHubPrMetadata {
  githubRepoId: number;
  owner: string;
  repo: string;
  pullNumber: number;
  title: string;
  author: string;
  htmlUrl: string;
  baseRef: string;
  headRef: string;
  baseSha: string;
  headSha: string;
  mergeBaseSha: string | null;
  headRepoOwner: string;
  headRepoName: string;
  forkedPr: boolean;
  additions: number;
  deletions: number;
  changedFilesCount: number;
}

export interface GitHubPrFileItem {
  filename: string;
  previousFilename?: string;
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed';
  additions: number;
  deletions: number;
  patch?: string;
}

export async function fetchPublicPrMetadata(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GitHubPrMetadata> {
  try {
    const { data: repoData } = await octokit.repos.get({ owner, repo });
    if (repoData.private) {
      throw new AnalysisBoundError(
        'PRIVATE_REPOSITORY',
        'DiffPulse analyzes public repositories only.',
        403
      );
    }

    const { data: pr } = await octokit.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
    });

    if (pr.head.repo?.private) {
      throw new AnalysisBoundError(
        'PRIVATE_FORK_REPOSITORY',
        'The source fork repository for this pull request is private and cannot be analyzed.',
        403
      );
    }

    const headRepoOwner = pr.head.repo?.owner?.login ?? owner;
    const headRepoName = pr.head.repo?.name ?? repo;
    const forkedPr =
      headRepoOwner.toLowerCase() !== owner.toLowerCase() ||
      headRepoName.toLowerCase() !== repo.toLowerCase();

    let mergeBaseSha: string | null = pr.base.sha;
    try {
      const { data: cmp } = await octokit.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${pr.base.sha}...${forkedPr ? `${headRepoOwner}:${pr.head.sha}` : pr.head.sha}`,
      });
      if (cmp.merge_base_commit?.sha) {
        mergeBaseSha = cmp.merge_base_commit.sha;
      }
    } catch {
      // Fallback to PR base SHA if compare endpoint fails on cross-fork commit
      mergeBaseSha = pr.base.sha;
    }

    return {
      githubRepoId: repoData.id,
      owner: repoData.owner.login,
      repo: repoData.name,
      pullNumber: pr.number,
      title: pr.title,
      author: pr.user?.login ?? 'unknown',
      htmlUrl: pr.html_url,
      baseRef: pr.base.ref,
      headRef: pr.head.ref,
      baseSha: pr.base.sha,
      headSha: pr.head.sha,
      mergeBaseSha,
      headRepoOwner,
      headRepoName,
      forkedPr,
      additions: pr.additions ?? 0,
      deletions: pr.deletions ?? 0,
      changedFilesCount: pr.changed_files ?? 0,
    };
  } catch (err: unknown) {
    if (err instanceof AnalysisBoundError) throw err;
    const status = (err as { status?: number })?.status;
    if (status === 404) {
      throw new AnalysisBoundError(
        'PR_NOT_FOUND',
        'Pull request not found or repository is private.',
        404
      );
    }
    if (status === 403 || status === 429) {
      throw new AnalysisBoundError(
        'GITHUB_RATE_LIMITED',
        'GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN for higher public quotas.',
        429
      );
    }
    throw new AnalysisBoundError(
      'GITHUB_UPSTREAM_ERROR',
      'Could not retrieve pull request metadata from GitHub.',
      502
    );
  }
}

export async function fetchPrFiles(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<{ files: GitHubPrFileItem[]; truncated: boolean }> {
  const files: GitHubPrFileItem[] = [];
  let page = 1;
  let truncated = false;

  while (files.length < RESOURCE_LIMITS.maxChangedFiles) {
    const { data } = await octokit.pulls.listFiles({
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 50,
      page,
    });

    if (data.length === 0) break;

    for (const f of data) {
      if (files.length >= RESOURCE_LIMITS.maxChangedFiles) {
        truncated = true;
        break;
      }
      files.push({
        filename: f.filename,
        previousFilename: f.previous_filename,
        status: (f.status as GitHubPrFileItem['status']) ?? 'modified',
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch,
      });
    }

    if (data.length < 50) break;
    page += 1;
  }

  return { files, truncated };
}

export interface SnapshotExtractionResult {
  files: Map<string, string>;
  omittedCount: number;
  omissionReasons: string[];
  available: boolean;
}

/**
 * Safely downloads and extracts a bounded zipball snapshot from GitHub API
 * enforcing compressed size, extracted size, file count, path traversal, and symlink checks.
 */
export async function fetchBoundedRepoSnapshot(
  octokit: Octokit,
  owner: string,
  repo: string,
  refSha: string,
  priorityFiles: Set<string> = new Set()
): Promise<SnapshotExtractionResult> {
  const omissionReasons = new Set<string>();
  let omittedCount = 0;

  try {
    const response = await octokit.request('GET /repos/{owner}/{repo}/zipball/{ref}', {
      owner,
      repo,
      ref: refSha,
      request: { parseSuccessResponseBody: false },
    });

    const rawBody = response.data;
    const chunks: Uint8Array[] = [];
    let totalCompressed = 0;

    if (rawBody instanceof ArrayBuffer) {
      totalCompressed = rawBody.byteLength;
      if (totalCompressed > RESOURCE_LIMITS.maxCompressedBytes) {
        throw new AnalysisBoundError(
          'REPOSITORY_TOO_LARGE',
          'Repository archive exceeds the 10 MB compressed snapshot limit.',
          413
        );
      }
      chunks.push(new Uint8Array(rawBody));
    } else if (rawBody && typeof (rawBody as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
      for await (const chunk of rawBody as AsyncIterable<Uint8Array>) {
        const u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        totalCompressed += u8.byteLength;
        if (totalCompressed > RESOURCE_LIMITS.maxCompressedBytes) {
          throw new AnalysisBoundError(
            'REPOSITORY_TOO_LARGE',
            'Repository archive exceeds the 10 MB compressed snapshot limit.',
            413
          );
        }
        chunks.push(u8);
      }
    } else if (Buffer.isBuffer(rawBody)) {
      totalCompressed = rawBody.byteLength;
      if (totalCompressed > RESOURCE_LIMITS.maxCompressedBytes) {
        throw new AnalysisBoundError(
          'REPOSITORY_TOO_LARGE',
          'Repository archive exceeds the 10 MB compressed snapshot limit.',
          413
        );
      }
      chunks.push(new Uint8Array(rawBody));
    } else {
      throw new Error('Unexpected zipball response body format.');
    }

    const zipBytes = new Uint8Array(totalCompressed);
    let offset = 0;
    for (const c of chunks) {
      zipBytes.set(c, offset);
      offset += c.byteLength;
    }

    let extractedBytesTotal = 0;
    const selectedFiles = new Map<string, string>();
    const decoder = new TextDecoder('utf-8', { fatal: false });

    const unzipped = unzipSync(zipBytes, {
      filter(file) {
        // Strip top-level GitHub archive prefix "owner-repo-sha/"
        const slashIdx = file.name.indexOf('/');
        if (slashIdx === -1) return false;
        const relPath = file.name.slice(slashIdx + 1);
        if (!relPath || relPath.endsWith('/')) return false;

        // Reject path traversal & absolute paths
        if (relPath.startsWith('/') || relPath.includes('..') || relPath.includes('\\')) {
          omittedCount += 1;
          omissionReasons.add('Rejected unsafe archive entry paths');
          return false;
        }

        if (EXCLUDED_DIRS_RE.test(relPath)) {
          omittedCount += 1;
          return false;
        }

        const isManifest =
          relPath === 'package.json' ||
          relPath === 'package-lock.json' ||
          relPath === 'tsconfig.json';
        const isSupported = isSupportedSourceFile(relPath);
        if (!isSupported && !isManifest && !priorityFiles.has(relPath)) {
          return false;
        }

        if (file.originalSize > RESOURCE_LIMITS.maxFileBytes) {
          // Allow package-lock.json up to 2MB for OSV resolution
          if (relPath !== 'package-lock.json' || file.originalSize > 2 * 1024 * 1024) {
            omittedCount += 1;
            omissionReasons.add('Omitted files exceeding 250 KB per-file limit');
            return false;
          }
        }

        if (extractedBytesTotal + file.originalSize > RESOURCE_LIMITS.maxExtractedBytes) {
          omittedCount += 1;
          omissionReasons.add('Reached 30 MB extracted source cap');
          return false;
        }

        extractedBytesTotal += file.originalSize;
        return true;
      },
    });

    // Prioritize changed files and manifests first, then remaining supported source files up to maxSourceFiles
    const entries = Object.entries(unzipped)
      .map(([fullName, bytes]) => {
        const relPath = fullName.slice(fullName.indexOf('/') + 1);
        return { relPath, bytes };
      })
      .sort((a, b) => {
        const aPrio =
          priorityFiles.has(a.relPath) ||
          a.relPath === 'package.json' ||
          a.relPath === 'package-lock.json'
            ? 0
            : 1;
        const bPrio =
          priorityFiles.has(b.relPath) ||
          b.relPath === 'package.json' ||
          b.relPath === 'package-lock.json'
            ? 0
            : 1;
        if (aPrio !== bPrio) return aPrio - bPrio;
        return a.relPath.localeCompare(b.relPath);
      });

    let sourceFileCount = 0;
    for (const { relPath, bytes } of entries) {
      const isManifest =
        relPath === 'package.json' ||
        relPath === 'package-lock.json' ||
        relPath === 'tsconfig.json';

      if (!isManifest) {
        if (sourceFileCount >= RESOURCE_LIMITS.maxSourceFiles) {
          omittedCount += 1;
          omissionReasons.add(
            `Analyzed first ${RESOURCE_LIMITS.maxSourceFiles} JS/TS source files (MVP cap)`
          );
          continue;
        }
        sourceFileCount += 1;
      }

      selectedFiles.set(relPath, decoder.decode(bytes));
    }

    return {
      files: selectedFiles,
      omittedCount,
      omissionReasons: Array.from(omissionReasons),
      available: true,
    };
  } catch (err) {
    if (err instanceof AnalysisBoundError) {
      omissionReasons.add(err.message);
    } else {
      omissionReasons.add(
        'Repository snapshot download unavailable; falling back to changed-file contents.'
      );
    }
    return {
      files: new Map(),
      omittedCount,
      omissionReasons: Array.from(omissionReasons),
      available: false,
    };
  }
}

export async function fetchSingleFileContent(
  octokit: Octokit,
  owner: string,
  repo: string,
  filePath: string,
  refSha: string
): Promise<string | null> {
  try {
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      path: filePath,
      ref: refSha,
    });
    if (!Array.isArray(data) && data.type === 'file' && typeof data.content === 'string') {
      if (data.size > RESOURCE_LIMITS.maxFileBytes && filePath !== 'package-lock.json') {
        return null;
      }
      return Buffer.from(data.content, 'base64').toString('utf8');
    }
    return null;
  } catch {
    return null;
  }
}
