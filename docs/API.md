# DiffPulse REST API Reference

All API routes are served by `server.ts` under `/api/*`. Responses use JSON with consistent error envelopes:

```json
{
  "error": {
    "code": "INVALID_PR_URL",
    "message": "Provide a valid public GitHub PR URL matching https://github.com/owner/repo/pull/123."
  }
}
```

---

## Endpoints

### `POST /api/analyze`
Submit a public GitHub Pull Request for analysis.

**Request Body**
```json
{
  "prUrl": "https://github.com/owner/repo/pull/42",
  "enableAI": true
}
```

**Responses**
- `202 Accepted` — New analysis job queued or currently running:
  ```json
  { "reportId": "uuid", "status": "queued", "cached": false }
  ```
- `200 OK` — Fresh cached report reused for the exact commit SHAs and configuration:
  ```json
  { "reportId": "uuid", "status": "completed", "cached": true }
  ```
- `400` / `403` / `404` / `429` — Invalid URL, private repository or private fork source, missing PR, or rate limit reached.

---

### `GET /api/reports/:id/status`
Poll real workflow execution stage and progress (`queued`, `running`, `completed`, `partial`, or `failed`).

```json
{
  "id": "uuid",
  "status": "running",
  "stage": "building_dependency_graph",
  "progress": 55,
  "errorCode": null
}
```

---

### `GET /api/reports/:id`
Retrieve a sanitized report payload containing PR metadata, changed files/functions, file & function blast-radius graphs, deterministic security findings, OSV dependency results, readiness score breakdown, coverage metadata, and optional AI review.

---

### `DELETE /api/reports/:id`
Delete a report you submitted (requires matching Firebase Auth `Authorization: Bearer <idToken>`).

---

### `GET /api/reports/recent`
List recent completed/partial public analysis summaries.

---

### `GET /api/me/reports`
List reports submitted by the currently authenticated user (`Authorization: Bearer <idToken>`).

---

### `GET /api/demo`
Returns the precomputed interactive demo report fixture (`acme-commerce/checkout-engine #42`).

---

### `POST /api/feedback`
Record helpfulness feedback for a report.

```json
{
  "reportId": "uuid",
  "helpful": true,
  "message": "Blast-radius graph caught an indirect caller in checkout.ts."
}
```

---

### `POST /api/webhook/github`
Receives signed GitHub App `pull_request` and `installation` events.
- Verifies `X-Hub-Signature-256` against raw request bytes using `crypto.timingSafeEqual` before JSON parsing.
- Deduplicates `X-GitHub-Delivery` via `webhook_deliveries`.
- Rejects private repositories even if the app is installed.

---

### `POST /api/webhook/verify-demo`
Interactive HMAC-SHA256 verification helper used by `/install` to test signature verification logic against sample payloads without exposing any server secrets.

---

### `GET /api/health`
Returns service health and active analyzer/model metadata without exposing secrets or database credentials.

```json
{
  "status": "ok",
  "service": "diffpulse",
  "analyzerVersion": "1.0.0",
  "aiModel": "gemini-4-hydrogen",
  "timestamp": "2026-12-08T17:27:25.749Z"
}
```
