export interface ParsedGitHubPrUrl {
  owner: string;
  repo: string;
  pullNumber: number;
  canonicalUrl: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Strictly validates and parses a public GitHub Pull Request URL.
 * Accepts only https://github.com/{owner}/{repo}/pull/{number} (with optional trailing slash or /files|/commits).
 * Rejects non-GitHub hosts, IP addresses, credentials, ports, query strings, and path traversal.
 */
export function parseGitHubPrUrl(input: string): ParsedGitHubPrUrl | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 300) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname.toLowerCase() !== 'github.com') return null;
  if (parsed.port !== '') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.search !== '' || parsed.hash !== '') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 4 || segments.length > 5) return null;

  const [owner, repo, pullLiteral, numStr, extra] = segments;
  if (pullLiteral !== 'pull') return null;
  if (extra !== undefined && extra !== 'files' && extra !== 'commits' && extra !== 'checks') {
    return null;
  }

  if (!OWNER_RE.test(owner)) return null;
  if (!REPO_RE.test(repo) || repo === '.' || repo === '..' || repo.includes('..')) {
    return null;
  }

  if (!/^[1-9][0-9]{0,7}$/.test(numStr)) return null;
  const pullNumber = Number.parseInt(numStr, 10);
  if (!Number.isSafeInteger(pullNumber) || pullNumber <= 0) return null;

  return {
    owner,
    repo,
    pullNumber,
    canonicalUrl: `https://github.com/${owner}/${repo}/pull/${pullNumber}`,
  };
}
