# DiffPulse — Live PR Blast-Radius & Security Analyzer

[![CI](https://github.com/<your-username>/diffpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/<your-username>/diffpulse/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F766E.svg)](LICENSE)

**DiffPulse** is a full-stack public GitHub Pull Request blast-radius and security analyzer for JavaScript and TypeScript codebases. Paste any public GitHub PR URL—no account required—to extract changed AST symbols, compute downstream file and function impact via multi-source BFS, run 12 deterministic security checks plus OSV dependency audits, and optionally generate a scoped Gemini AI logic review.

> **Core design principle:** Static analysis must stand on its own. Deterministic AST dependency graphs, static security checks, OSV vulnerability scanning, and the versioned Merge Readiness Score always complete even when AI review is disabled or unavailable.

---

## Screenshots

### Landing & Instant PR Submission
![DiffPulse Landing Page](docs/screenshots/landing.png)

### Interactive Blast-Radius Graph & Node Inspector
![DiffPulse Blast-Radius Graph](docs/screenshots/blast-radius-graph.png)

---

## Key Capabilities

- **AST Changed-Function Detection (`@babel/parser` + `diff`)** — Parses JS, JSX, TS, and TSX files from immutable `merge_base` and `head` GitHub snapshots without ever installing or executing repository code. Maps unified diff hunks to overlapping function declarations, arrow functions, class methods, constructors, and nested functions.
- **Reverse Dependency Graph & Multi-Source BFS (`@xyflow/react` + `@dagrejs/dagre`)** — Builds directed file-import and function-call graphs, reverses edges, and executes cycle-safe $O(V + E)$ multi-source BFS to identify direct (depth 1) and indirect (depth 2+) dependents plus top-10% hub scores.
- **Deterministic Security Engine (12 Rules) & Secret Redaction** — Runs static regex/entropy and AST rules (`SEC-001` through `SEC-011`) on newly introduced diff risk, redacting potential credentials to `[REDACTED_SECRET]` before storage, logging, or AI prompts.
- **OSV.dev Dependency Vulnerability Scanner (`SEC-012`)** — Diffs `package.json` and `package-lock.json`, resolves exact added/updated npm versions, queries `https://api.osv.dev/v1/querybatch`, deduplicates advisory aliases, and explicitly marks unresolved ranges when a lockfile is absent.
- **Deterministic Merge Readiness Score (`v1.0.0`)** — Transparent weighted risk score combining Security (35%), Blast Radius (30%), Dependency Risk (20%), and Change Complexity (15%), capped at `39/100` for high-confidence critical findings and marked provisional when scan coverage is partial.
- **Optional Scoped Gemini AI Review (`@google/genai`)** — Ranks changed functions by change size, dependent count, export status, and security relevance, sends up to 10 functions with immediate caller/callee context, validates output with Zod, and verifies returned file paths/lines against supplied context.
- **PostgreSQL Persistence & Commit-Aware Caching (Drizzle ORM)** — Deduplicates concurrent PR analyses atomically via SHA-256 cache keys over repository ID, PR number, base/head/merge-base SHAs, analyzer version, and AI settings.
- **Signed GitHub App Webhooks** — Verifies `X-Hub-Signature-256` against raw request bytes with `crypto.timingSafeEqual`, deduplicates `X-GitHub-Delivery` IDs, and formats idempotent single-comment PR summaries.

---

## System Architecture

```mermaid
flowchart TD
  U[Public Web User] --> API[Express + Vite Full-Stack Server]
  GH[GitHub App Webhook] --> WH[HMAC-SHA256 Raw-Body Verifier]
  WH --> API
  API --> CACHE{Fresh Cached Report?}
  CACHE -->|Yes| DB[(PostgreSQL via Drizzle ORM)]
  CACHE -->|No| PIPE[Async Bounded Analysis Pipeline]
  PIPE --> FETCH[Octokit Immutable Snapshots & Diff]
  FETCH --> AST[AST Extractor & Diff Overlap]
  FETCH --> SEC[12-Rule Static Security + Redaction]
  FETCH --> DEP[Lockfile Diff & OSV.dev Batch API]
  AST --> GRAPH[Reverse Dependency Graph & Multi-Source BFS]
  AST --> AI[Optional Scoped Gemini Review]
  SEC --> AI
  GRAPH --> SCORE[Deterministic Readiness Score v1.0.0]
  SEC --> SCORE
  DEP --> SCORE
  AI -. advisory only .-> DB
  SCORE --> DB
  DB --> REPORT[Interactive Report & React Flow Graph]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for algorithm details and [docs/API.md](docs/API.md) for full endpoint documentation.

---

## Merge Readiness Score (`v1.0.0`)

All risk factors are normalized to $[0, 1]$:

| Factor | Weight | Formula |
| :--- | :---: | :--- |
| **Security ($S$)** | 35% | $\min\left(1,\; \frac{10N_c + 5N_h + 2N_m + N_l}{20}\right)$ |
| **Blast Radius ($B$)** | 30% | $\min\left(1,\; \frac{\text{impacted unchanged files}}{20}\right)$ |
| **Dependency Risk ($D$)** | 20% | Same severity-weighted formula on deduplicated OSV advisories |
| **Change Complexity ($C$)** | 15% | $\min\left(1,\; \frac{\text{added} + \text{deleted lines}}{1000}\right)$ |

$$R = 0.35S + 0.30B + 0.20D + 0.15C \qquad \text{Readiness} = \text{round}(100 \times (1 - R))$$

- Any high-confidence **critical** static or dependency finding caps the score at **39/100**.
- Unverified AI findings are displayed separately and never alter the deterministic score.

---

## Security & Resource Bounds

- **SSRF Protection**: Strict regex validation accepts only `https://github.com/<owner>/<repo>/pull/<number>`. Fixed GitHub API hosts only.
- **No Code Execution**: Repositories are parsed purely as text/AST; `npm install` and repository scripts are never executed.
- **Archive Safety**: Bounded zipball extraction enforces path-traversal/symlink rejection, 10 MB compressed limit, 30 MB extracted limit, 250 KB max file size, 50 changed files, and 500 analyzed source files.
- **Credential Hygiene**: Detected secrets are replaced with `[REDACTED_SECRET]` before persistence or AI prompts.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, `@xyflow/react`, `@dagrejs/dagre`, `lucide-react` |
| **Backend** | Node.js, Express, `tsx`, Zod, `@octokit/rest`, `fflate`, `diff` |
| **AST & Analysis** | `@babel/parser` (JS/JSX/TS/TSX), custom reverse-graph & multi-source BFS engine |
| **Security & Audit** | 12 deterministic rules + `api.osv.dev/v1/querybatch` |
| **Optional AI** | `@google/genai` (server-side structured JSON + Zod validation) |
| **Database & Auth** | PostgreSQL, Drizzle ORM (`pg`), Firebase Auth (optional Google Sign-In for saved history) |

---

## Local Setup

### 1. Prerequisites
- Node.js 20+
- PostgreSQL 15+ (local or hosted)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your local PostgreSQL credentials (plus optional `GITHUB_TOKEN` and `GEMINI_API_KEY`):

```bash
cp .env.example .env
```

### 4. Push Database Schema
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### 5. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000). Visit `/demo` for the precomputed interactive fixture report or paste any public JS/TS GitHub PR URL on `/`.

---

## Verification & Testing

Run the full typecheck, deterministic unit test suite, and production build:

```bash
# TypeScript strict typecheck
npm run lint

# Unit tests (URL validation, AST extraction, diff overlap, BFS cycles/hubs,
# security redaction, OSV audit, readiness scoring, cache keys, HMAC webhook)
npm test

# Production build
npm run build
```

Current verified unit test suite (`src/lib/analyzer/analyzer.test.ts`): **8/8 passing**.

---

## Project Structure

```text
diffpulse/
├── server.ts                       # Express REST API + Vite dev/static server
├── docs/
│   ├── ARCHITECTURE.md             # Algorithms, bounds, and schema reference
│   ├── API.md                      # REST API contract & error codes
│   └── screenshots/                # Application screenshots
├── src/
│   ├── components/
│   │   ├── graph/                  # React Flow canvas, Dagre layout, CustomNode
│   │   ├── landing/                # Hero, PR submission bar, demo preview
│   │   ├── layout/                 # TopNav & Footer
│   │   ├── pages/                  # Docs, Install (HMAC tester), Privacy, Changelog, History
│   │   └── reports/                # Polling progress view & tabbed report dashboard
│   ├── db/                         # Drizzle PostgreSQL schema, Pool client, queries
│   ├── lib/
│   │   ├── ai/                     # AST-ranked context builder & scoped Gemini client
│   │   ├── analyzer/               # AST parser, diff mapper, dependency graph, BFS, unit tests
│   │   ├── demo/                   # Precomputed interactive demo report
│   │   ├── github/                 # Strict URL validator, Octokit snapshots, HMAC webhook
│   │   ├── pipeline/               # SHA-256 cache keys & async report orchestrator
│   │   ├── scoring/                # Deterministic Merge Readiness Score v1.0.0
│   │   └── security/               # 12 static rules, secret redactor, OSV lockfile scanner
│   └── types/                      # Shared TypeScript interfaces
└── .github/workflows/ci.yml        # Automated lint, unit tests, and build CI
```

---

## License

MIT — see [LICENSE](LICENSE).
