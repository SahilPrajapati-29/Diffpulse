# DiffPulse

[![CI](https://github.com/SahilPrajapati-29/Diffpulse/actions/workflows/ci.yml/badge.svg)](https://github.com/SahilPrajapati-29/Diffpulse/actions/workflows/ci.yml)
[![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F766E.svg)](LICENSE)

DiffPulse analyzes public GitHub pull requests in JavaScript and TypeScript repositories. It identifies changed functions, maps downstream dependencies, scans for security and dependency issues, and presents the results as an interactive blast-radius graph with a transparent readiness score.

**Live app:** [diffpulse.onrender.com](https://diffpulse.onrender.com/) · **Demo:** [Try the sample report](https://diffpulse.onrender.com/demo) · **API:** [docs/API.md](docs/API.md) · **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## What it does

1. Accepts a public GitHub pull request URL.
2. Compares immutable base, head, and merge-base snapshots to find changed functions.
3. Traces downstream file and function dependencies to show the potential blast radius.
4. Runs deterministic security checks and checks changed npm dependencies against OSV.dev.
5. Calculates a readiness score and displays findings in a report. An optional Gemini review adds advisory context.

The static analysis and score do not depend on AI. AI review is optional and does not change the score.

## Features

- **Changed-function analysis:** Parses JavaScript, JSX, TypeScript, and TSX with Babel and maps diff hunks to affected symbols.
- **Blast-radius graph:** Traverses reverse file-import and function-call dependencies with cycle-safe breadth-first search.
- **Security checks:** Checks changed code for common risks, including hardcoded credentials, dynamic code execution, unsafe HTML, weak hashing, and sensitive-data logging.
- **Dependency audit:** Checks changed, resolved npm package versions against OSV.dev advisories.
- **Readiness score:** Combines security, blast radius, dependency risk, and change complexity. Critical findings cap the score; incomplete scans are marked provisional.
- **Optional Gemini review:** Sends a bounded selection of changed functions and nearby context for an advisory logic review.
- **Reports and integrations:** Stores reports in PostgreSQL, supports optional Firebase-authenticated history, and provides signed GitHub App webhook endpoints.

## Screenshots

![DiffPulse landing page](docs/screenshots/landing.png)

![DiffPulse blast-radius graph](docs/screenshots/blast-radius-graph.png)

## Run locally

### Requirements

- Node.js 22
- PostgreSQL 15 or later. [Neon](https://neon.tech) works for a hosted database.

### Install and configure

```bash
git clone https://github.com/SahilPrajapati-29/Diffpulse.git
cd Diffpulse
npm install
```

Copy `.env.example` to `.env` and set the database connection values. On macOS/Linux:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Set these variables in `.env`:

| Variable | Required | Description |
| --- | :---: | --- |
| `SQL_HOST` | Yes | PostgreSQL hostname; for Neon, use the hostname from the connection details. |
| `SQL_PORT` | No | PostgreSQL port; defaults to `5432`. |
| `SQL_DB_NAME` | Yes | Database name. |
| `SQL_USER` | Yes | Database user. |
| `SQL_PASSWORD` | Yes | Database password. |
| `SQL_SSL` | For hosted DBs | Set to `true` for Neon or another TLS database. Neon hosts also enable SSL automatically. |
| `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` | No | Optional credentials for Drizzle schema changes; defaults to `SQL_USER` / `SQL_PASSWORD`. |
| `GEMINI_API_KEY` | No | Enables optional Gemini review. |
| `GEMINI_MODEL` | No | Gemini model override; defaults to `gemini-4-hydrogen`. |
| `GITHUB_TOKEN` | No | Raises the GitHub API rate limit for public requests. |
| `APP_URL` | No | Public application URL. |

Keep `.env` local. It is ignored by Git; never commit credentials.

### Create or update the database schema

```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

This applies the Drizzle schema to the configured PostgreSQL database. The schema defines `users`, `repositories`, `reports`, `installations`, `webhook_deliveries`, and `feedback`.

### Start the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Visit `/demo` to explore a precomputed report, or submit a public JavaScript/TypeScript pull request. Check `/api/health` for the service health endpoint.

## API overview

All endpoints are served by the Express server. See [docs/API.md](docs/API.md) for request and response details.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/analyze` | Queue analysis for a public pull request. |
| `GET` | `/api/reports/:id/status` | Read report progress and status. |
| `GET` | `/api/reports/:id` | Retrieve a report. |
| `GET` | `/api/reports/recent` | List recent public reports. |
| `GET` | `/api/me/reports` | List reports for the authenticated user. |
| `GET` | `/api/demo` | Retrieve the sample report fixture. |
| `POST` | `/api/feedback` | Submit report feedback. |
| `POST` | `/api/webhook/github` | Receive signed GitHub App events. |
| `GET` | `/api/health` | Check service health. |

## Security notes

- Only public GitHub pull requests are accepted. Repository source is downloaded as an archive and parsed as text; DiffPulse does not install dependencies or execute code from analyzed repositories.
- Archive paths and size limits are checked to bound resource use.
- Suspected credentials are redacted before findings are stored or passed to optional AI review.
- GitHub webhooks use HMAC-SHA256 signature verification and delivery-ID deduplication.
- Findings are static-analysis signals. Review them with your normal code review and testing process.

## Deploy to Render

The repository includes a [Render Blueprint](render.yaml) configured for a Node web service on the `main` branch with auto-deploy enabled. Create or connect the service, then provide its environment variables in Render:

| Setting | Value |
| --- | --- |
| Build command | `npm install --include=dev && npm run build` |
| Start command | `npx tsx server.ts` |
| Health check path | `/api/health` |

Configure `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD` with your Neon connection details. The Blueprint sets `SQL_SSL=true` and `SQL_PORT=5432`. `GEMINI_API_KEY`, `GITHUB_TOKEN`, and `APP_URL` are optional. Set secrets in Render's environment settings, not in source control. Schema changes are applied separately using the Drizzle command above.

## Development checks

```bash
npm run lint   # TypeScript typecheck
npm test       # Unit tests
npm run build  # Production frontend build
```

GitHub Actions runs these checks on pushes and pull requests to `main` using Node.js 22.

## Project structure

```text
Diffpulse/
├── server.ts                 # Express API and Vite dev/production server
├── render.yaml               # Render service and environment configuration
├── Dockerfile                # Container build
├── docs/
│   ├── API.md                # API reference
│   ├── ARCHITECTURE.md       # Analysis pipeline and database design
│   └── screenshots/          # UI screenshots
└── src/
    ├── components/           # React pages, report views, and graph UI
    ├── db/                   # Drizzle schema, connection, and queries
    ├── lib/analyzer/         # AST parsing, diff mapping, and dependency graph
    ├── lib/security/         # Security rules and OSV dependency checks
    ├── lib/pipeline/         # Report orchestration and cache keys
    └── lib/scoring/          # Readiness score calculation
```

## License

DiffPulse is licensed under the [MIT License](LICENSE).
