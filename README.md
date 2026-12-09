# DiffPulse — Live PR Blast-Radius & Security Analyzer

[![CI](https://github.com/<your-username>/Diffpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/<your-username>/Diffpulse/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22%20LTS-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon%20%2F%20Drizzle-4169E1?logo=postgresql&logoColor=white)](https://orm.drizzle.team/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F766E.svg)](LICENSE)

> **Live App:** [`https://<your-render-app>.onrender.com`](https://<your-render-app>.onrender.com) · **Interactive Demo:** [`/demo`](https://<your-render-app>.onrender.com/demo) · **Architecture Docs:** [ARCHITECTURE.md](docs/ARCHITECTURE.md) · **API Reference:** [API.md](docs/API.md)

**DiffPulse** is a full-stack public GitHub Pull Request blast-radius and security analyzer for JavaScript and TypeScript codebases. Paste any public GitHub PR URL—no account required—to extract changed AST symbols, trace downstream file and function impact via multi-source BFS, run 12 deterministic security and dependency checks, and optionally generate a scoped Gemini AI logic review.

---

## Why DiffPulse?

Standard PR diffs show *what changed*, not *what else in the repository depends on it*. In fast-moving and AI-assisted codebases, a small edit in a shared helper can silently affect downstream checkout, auth, or API modules—or introduce subtle security regressions and vulnerable dependencies.

DiffPulse solves this with a **static-first pipeline**: deterministic AST parsing, reverse-dependency graph traversal, static security rules, OSV vulnerability scanning, and a transparent Merge Readiness Score always complete cleanly even if AI review is disabled or unavailable.

---

## Screenshots

### Landing Page & Instant PR Analysis
![DiffPulse Landing Page](docs/screenshots/landing.png)

### Interactive Blast-Radius Graph & Node Inspector
![DiffPulse Blast-Radius Graph](docs/screenshots/blast-radius-graph.png)

---

## Core Features

| Feature | Implementation Highlights |
| :--- | :--- |
| **AST Changed-Function Detection** | Parses JS, JSX, TS, and TSX modules from immutable GitHub `merge_base` and `head` snapshots using `@babel/parser` and `diff` without ever installing or executing repository code. Maps unified diff hunks to overlapping function declarations, arrow functions, class methods, constructors, and nested functions. |
| **Reverse Dependency Graph & Multi-Source BFS** | Builds directed file-import and function-call graphs, reverses edges (`dependency → dependent`), and runs cycle-safe $O(V + E)$ multi-source BFS to calculate direct (`D1`) and indirect (`D2+`) impact plus top-10% hub scores. Rendered interactively with `@xyflow/react` and `@dagrejs/dagre`. |
| **12-Rule Deterministic Security Engine** | Scans newly introduced PR changes with regex/entropy and AST rules (`SEC-001`–`SEC-011`) and redacts suspected credentials to `[REDACTED_SECRET]` before storage, logging, or AI prompts. |
| **OSV.dev Dependency Audit (`SEC-012`)** | Diffs `package.json` and `package-lock.json`, queries `https://api.osv.dev/v1/querybatch` strictly for exact resolved npm versions, deduplicates advisory aliases, and flags unresolved version ranges when no lockfile is present. |
| **Deterministic Merge Readiness Score (`v1.0.0`)** | Transparent weighted score combining Security (35%), Blast Radius (30%), Dependency Risk (20%), and Change Complexity (15%), capped at `39/100` for high-confidence critical findings and marked provisional when scan coverage is partial. |
| **Optional Scoped Gemini AI Review** | Ranks changed functions by change size, dependent count, export status, and security relevance; sends up to 10 functions with immediate caller/callee context to `@google/genai`, validates structured JSON output with Zod, and verifies every cited path/line against supplied context. |
| **Commit-Aware PostgreSQL Caching** | Uses Drizzle ORM + PostgreSQL with atomic SHA-256 `cache_key` deduplication across repository ID, PR number, base/head/merge-base SHAs, analyzer version, and AI settings. |
| **Signed GitHub App Webhooks** | Verifies raw-body `X-Hub-Signature-256` with `crypto.timingSafeEqual`, deduplicates `X-GitHub-Delivery` IDs, rejects private repositories, and includes an interactive verifier on `/install`. |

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
  FETCH --> SEC[11 Static Security Rules + Redaction]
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

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for algorithm formulas and schema details, and [docs/API.md](docs/API.md) for full REST API documentation.

---

## Deterministic Security Rules

| Rule ID | Check | Default Severity |
| :--- | :--- | :---: |
| `SEC-001` | Potential hardcoded API key (pattern + entropy) | High |
| `SEC-002` | Potential private key material in source | Critical |
| `SEC-003` | Hardcoded password / credential literal | High |
| `SEC-004` | Dynamic `eval()` invocation | Medium |
| `SEC-005` | Dynamic `Function()` constructor | Medium |
| `SEC-006` | Potential SQL query string interpolation | High |
| `SEC-007` | Dynamic shell command construction (`exec` / `execSync`) | High |
| `SEC-008` | Disabled TLS certificate verification (`rejectUnauthorized: false`) | High |
| `SEC-009` | Potential unsafe HTML sink (`innerHTML` / `dangerouslySetInnerHTML`) | Medium |
| `SEC-010` | Weak password/crypto hashing (`md5` / `sha1`) | Medium |
| `SEC-011` | Potential sensitive-data logging | Medium |
| `SEC-012` | Newly introduced vulnerable npm dependency (via OSV.dev) | Variable |

---

## Merge Readiness Score (`v1.0.0`)

All four risk factors are normalized to $[0, 1]$:

| Factor | Weight | Normalization Formula |
| :--- | :---: | :--- |
| **Security ($S$)** | 35% | $\min\left(1,\; \frac{10N_c + 5N_h + 2N_m + N_l}{20}\right)$ |
| **Blast Radius ($B$)** | 30% | $\min\left(1,\; \frac{\text{impacted unchanged files}}{20}\right)$ |
| **Dependency Risk ($D$)** | 20% | Same severity-weighted formula on deduplicated OSV advisories |
| **Change Complexity ($C$)** | 15% | $\min\left(1,\; \frac{\text{added} + \text{deleted lines}}{1000}\right)$ |

$$R = 0.35S + 0.30B + 0.20D + 0.15C \qquad \text{Readiness} = \text{round}(100 \times (1 - R))$$

- Any high-confidence **critical** static or dependency finding caps the score at **39/100**.
- Missing or truncated analysis stages are disclosed explicitly as **provisional**—never substituted with zero risk.
- AI suggestions are advisory and never modify the deterministic score.

---

## Security & Resource Bounds

- **SSRF Protection:** Strict URL parser accepts only `https://github.com/<owner>/<repo>/pull/<number>`. Outbound requests target fixed GitHub and OSV.dev hosts only.
- **Zero Untrusted Execution:** Analyzed repositories are parsed purely as text/AST; `npm install` and repository scripts are never run.
- **Bounded Archives:** Rejects symlinks and path traversal entries; enforces caps of 10 MB compressed archive, 30 MB extracted source, 250 KB per file, 50 changed files, 500 analyzed source files, 150 displayed graph nodes, and 10 AI-reviewed functions.
- **Credential Redaction:** Suspected secrets are replaced with `[REDACTED_SECRET]` prior to database persistence, logs, or optional AI prompts.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, `@xyflow/react`, `@dagrejs/dagre`, `lucide-react` |
| **Backend** | Node.js 22 LTS, Express, `tsx`, Zod, `@octokit/rest`, `fflate`, `diff` |
| **AST & Graph** | `@babel/parser` (JS/JSX/TS/TSX), custom reverse-graph & multi-source BFS engine |
| **Security & Audit** | 12 deterministic rules + `api.osv.dev/v1/querybatch` |
| **Optional AI** | `@google/genai` (server-side structured JSON output + Zod validation) |
| **Database & Auth** | PostgreSQL (Neon / Cloud SQL), Drizzle ORM (`pg`), Firebase Auth (optional Google Sign-In) |
| **CI & Deployment** | GitHub Actions (`.github/workflows/ci.yml`), Render (`render.yaml`), Docker (`Dockerfile`) |

---

## Local Development Setup

### 1. Prerequisites
- **Node.js 22 LTS** (or 20+)
- **PostgreSQL 15+** (free [Neon](https://neon.tech) database or local Postgres)

### 2. Clone & Install
```bash
git clone https://github.com/<your-username>/Diffpulse.git
cd Diffpulse
npm install
```

### 3. Configure `.env`
Copy `.env.example` to `.env` and fill in your PostgreSQL values:
```bash
cp .env.example .env
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `SQL_HOST` | Yes | PostgreSQL hostname (e.g. `ep-xxx.neon.tech` or `localhost`) |
| `SQL_PORT` | Yes | PostgreSQL port (`5432`) |
| `SQL_DB_NAME` | Yes | Database name (e.g. `neondb` or `diffpulse`) |
| `SQL_USER` | Yes | Database username |
| `SQL_PASSWORD` | Yes | Database password |
| `SQL_SSL` | Yes (Neon) | Set `true` for Neon/hosted TLS PostgreSQL; `false` for local non-SSL |
| `GEMINI_API_KEY` | Optional | Enables optional scoped Gemini AI logic review |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-4-hydrogen` |
| `GITHUB_TOKEN` | Optional | Raises GitHub public API limit from 60 to 5,000 req/hr |
| `APP_URL` | Optional | Public URL of your deployed instance |

### 4. Push Database Schema
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

### 5. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000). Visit `/demo` for the interactive precomputed fixture report or paste any public JS/TS GitHub PR URL on `/`.

---

## Deployment (Render + Neon Free Tier)

DiffPulse includes [`render.yaml`](render.yaml) and [`Dockerfile`](Dockerfile) for continuous deployment from GitHub:

1. Create a free PostgreSQL database on [Neon](https://neon.tech) and push the schema once (`npx drizzle-kit push --config=src/db/drizzle.config.ts`).
2. On [Render](https://dashboard.render.com), create a **Web Service** connected to your GitHub `main` branch:
   - **Runtime:** `Node`
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npx tsx server.ts`
   - **Health Check Path:** `/api/health`
3. Add `NODE_ENV=production` and your `SQL_*` (plus optional `GEMINI_API_KEY` / `GITHUB_TOKEN`) environment variables and click **Deploy**. Every subsequent `git push origin main` triggers GitHub Actions CI and automatically redeploys Render.

---

## Testing & Verification

```bash
# TypeScript strict typecheck
npm run lint

# Deterministic unit tests (URL parser, AST extraction, diff overlap, BFS cycles/hubs,
# security redaction, OSV scanner, readiness score, cache keys, HMAC webhook)
npm test

# Production bundle build
npm run build
```

Verified unit test suite (`src/lib/analyzer/analyzer.test.ts`): **8/8 passing**.

---

## Project Structure

```text
Diffpulse/
├── server.ts                       # Express REST API + Vite dev / production static server
├── render.yaml                     # Render Blueprint configuration
├── Dockerfile                      # Production container build (Node 22 slim)
├── docs/
│   ├── ARCHITECTURE.md             # Algorithms, bounds, and DB schema reference
│   ├── API.md                      # REST API specification & error envelopes
│   └── screenshots/                # Live UI screenshots
├── src/
│   ├── components/
│   │   ├── graph/                  # React Flow canvas, Dagre layout, CustomNode, Node Inspector
│   │   ├── landing/                # Hero, PR URL submission bar, interactive demo preview
│   │   ├── layout/                 # TopNav & Footer
│   │   ├── pages/                  # Docs, Install (HMAC verifier), Privacy, Changelog, History
│   │   └── reports/                # Stage-based polling progress view & tabbed report dashboard
│   ├── db/                         # Drizzle PostgreSQL schema, SSL-aware Pool, atomic queries
│   ├── lib/
│   │   ├── ai/                     # AST-ranked context selector & scoped Gemini client
│   │   ├── analyzer/               # AST parser, diff mapper, dependency graph, BFS, unit tests
│   │   ├── demo/                   # Precomputed interactive fixture report
│   │   ├── github/                 # Strict URL validator, Octokit snapshots, HMAC webhook
│   │   ├── pipeline/               # SHA-256 cache keys & async job orchestrator
│   │   ├── scoring/                # Deterministic Merge Readiness Score v1.0.0
│   │   └── security/               # 12 static rules, secret redactor, OSV lockfile scanner
│   └── types/                      # Shared TypeScript interfaces
└── .github/workflows/ci.yml        # Automated GitHub Actions CI (Node 22)
```

---

## License

MIT — see [LICENSE](LICENSE).
