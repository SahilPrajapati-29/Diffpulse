# DiffPulse Architecture & Algorithms

This document summarizes the engineering architecture, static analysis algorithms, security controls, and database schema implemented in DiffPulse.

---

## 1. End-to-End Request Lifecycle

1. **Input Validation (`src/lib/github/url.ts`)**: `POST /api/analyze` validates the payload with Zod and enforces an exact regex matching `https://github.com/<owner>/<repo>/pull/<number>`.
2. **Public Metadata & Immutable Commits (`src/lib/github/client.ts`)**: Resolves the repository's immutable numeric `github_repo_id`, verifies public visibility (including fork source repositories), and records `base_sha`, `head_sha`, and `merge_base_sha`.
3. **Commit-Aware Deduplication (`src/lib/pipeline/cache-key.ts`)**: Computes a canonical SHA-256 `cache_key` over `[githubRepoId, prNumber, baseSha, headSha, mergeBaseSha, analyzerVersion, aiEnabled, aiModel]`. Fresh cached reports return `200 OK`; new jobs insert atomically and return `202 Accepted`.
4. **Bounded Snapshot Acquisition**: Fetches immutable zipball snapshots via GitHub REST API with strict limits (10 MB compressed, 30 MB extracted, 250 KB per source file, 500 analyzed source files, 50 changed PR files) and rejects symlinks or path traversal entries.
5. **AST Extraction & Diff Overlap (`src/lib/analyzer/ast.ts`, `diff.ts`)**:
   - Parses JS, JSX, TS, and TSX modules via `@babel/parser`.
   - Extracts qualified symbol identifiers (`path::Scope.name`), start/end lines, export flags, signatures, imports, re-exports, and call sites.
   - Maps unified diff hunks to overlapping function ranges via $\max(\text{fnStart}, \text{diffStart}) \le \min(\text{fnEnd}, \text{diffEnd})$ across both `merge_base` (deleted/modified) and `head` (added/modified) snapshots.
6. **Reverse Dependency Graph & Multi-Source BFS (`src/lib/analyzer/dependencies.ts`, `blast-radius.ts`)**:
   - Builds file-level import adjacency lists and function-level call adjacency lists.
   - Reverses edges (`dependency -> dependent`) so traversal flows from modified modules outward to downstream consumers.
   - Executes cycle-safe $O(V + E)$ multi-source BFS starting from all changed nodes at depth `0`, computing minimum hop distances (`1` = direct impact, `2+` = indirect impact).
   - Computes hub scores: $\text{HubScore}(v) = \frac{\text{directDependents}(v)}{\max(1, N - 1)}$, flagging the top 10% most-depended-upon nodes.
7. **Deterministic Security Engine (`src/lib/security/scanner.ts`, `secrets.ts`)**:
   - Runs 11 static rules (`SEC-001`..`SEC-011`) across changed files, comparing old vs. new findings to isolate newly introduced risk.
   - Redacts suspected credentials with `[REDACTED_SECRET]` before persisting findings or constructing AI context.
8. **OSV Dependency Scanner (`src/lib/security/dependencies.ts`)**:
   - Compares `package.json` and `package-lock.json` between base and head snapshots.
   - Queries `https://api.osv.dev/v1/querybatch` strictly for exact resolved versions (`SEC-012`), deduplicates aliases, and reports unresolved ranges explicitly if no lockfile is present.
9. **Optional Scoped Gemini AI Review (`src/lib/ai/context.ts`, `gemini.ts`)**:
   - Ranks changed functions by diff size, downstream dependent count, export status, and security relevance, selecting up to 10 functions within a bounded token budget.
   - Enforces structured JSON output validated by Zod and verifies every returned `functionId`, `filePath`, and `line` against supplied context.
   - Failures or timeouts degrade gracefully without failing the static report.
10. **Deterministic Readiness Score (`src/lib/scoring/calculate-score.ts`)**:
    - Produces `score` (0–100), normalized factor breakdown, critical-finding cap (`<= 39`), and provisional flags when coverage is incomplete.

---

## 2. Database Schema (`src/db/schema.ts`)

PostgreSQL stores relational identities, job deduplication constraints, and flexible JSONB report payloads across six tables:

| Table | Purpose |
| :--- | :--- |
| `users` | Optional Firebase Auth profiles for saving personal report history |
| `repositories` | Canonical GitHub repositories keyed by unique `github_repo_id` |
| `reports` | Analysis jobs, commit SHAs, unique `cache_key`, stage/progress, readiness score, sanitized `result` JSONB, expiration |
| `installations` | GitHub App installation-to-repository mappings |
| `webhook_deliveries` | Deduplicated `X-GitHub-Delivery` webhook receipts and dispatch status |
| `feedback` | Report helpfulness votes and optional notes |

Full repository archives, raw secrets, and raw AI prompts are never persisted in the database.
