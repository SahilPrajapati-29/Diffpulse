import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { parseGitHubPrUrl } from './src/lib/github/url.ts';
import {
  AnalysisBoundError,
  createGitHubClient,
  fetchPublicPrMetadata,
} from './src/lib/github/client.ts';
import { buildReportCacheKey } from './src/lib/pipeline/cache-key.ts';
import { ANALYZER_VERSION, enqueueAnalysisJob } from './src/lib/pipeline/orchestrator.ts';
import { getConfiguredGeminiModel } from './src/lib/ai/gemini.ts';
import { verifyGitHubWebhookSignature } from './src/lib/github/webhook.ts';
import { DEMO_REPORT_RESPONSE } from './src/lib/demo/demo-report.ts';
import {
  deleteReportByOwner,
  findOrCreateReportByCacheKey,
  getReportById,
  getReportStatusById,
  insertFeedback,
  listRecentPublicReports,
  listUserReports,
  recordWebhookDelivery,
  resetFailedReportForRetry,
  updateWebhookDelivery,
  upsertInstallation,
  upsertRepository,
} from './src/db/queries.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import type { AnalysisResultPayload, ReportRecordResponse, ReportStatus, WorkflowStage } from './src/types/report.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Simple bounded in-memory per-IP rate limiter for POST /api/analyze
const rateWindowMs = 60_000;
const maxAnalyzePerMin = 15;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAnalyzeRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(clientKey);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(clientKey, { count: 1, resetAt: now + rateWindowMs });
    return true;
  }
  if (bucket.count >= maxAnalyzePerMin) return false;
  bucket.count += 1;
  return true;
}

const AnalyzeBodySchema = z.object({
  prUrl: z.string().min(10).max(300),
  enableAI: z.boolean().optional().default(false),
});

const FeedbackBodySchema = z.object({
  reportId: z.string().uuid(),
  helpful: z.boolean(),
  message: z.string().max(1000).optional(),
});

const VerifyWebhookDemoSchema = z.object({
  payload: z.string().min(2).max(10000),
  secret: z.string().min(4).max(200),
  signature: z.string().optional(),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body capture strictly for GitHub webhook signature verification before JSON parsing
  app.post(
    '/api/webhook/github',
    express.raw({ type: 'application/json', limit: '2mb' }),
    async (req, res) => {
      const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
      if (!secret) {
        return res.status(503).json({
          error: {
            code: 'WEBHOOK_NOT_CONFIGURED',
            message: 'GitHub App webhook secret is not configured on this server.',
          },
        });
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      const signature = req.header('x-hub-signature-256');
      if (!verifyGitHubWebhookSignature(rawBody, signature, secret)) {
        return res.status(401).json({
          error: {
            code: 'INVALID_WEBHOOK_SIGNATURE',
            message: 'Invalid or missing X-Hub-Signature-256 header.',
          },
        });
      }

      const deliveryId = req.header('x-github-delivery');
      const eventType = req.header('x-github-event') || 'unknown';
      if (!deliveryId) {
        return res.status(400).json({
          error: { code: 'MISSING_DELIVERY_ID', message: 'Missing X-GitHub-Delivery header.' },
        });
      }

      try {
        const { isDuplicate } = await recordWebhookDelivery({ deliveryId, eventType });
        if (isDuplicate) {
          return res.status(200).json({ status: 'duplicate_ignored', deliveryId });
        }

        const payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;

        if (eventType === 'installation' || eventType === 'installation_repositories') {
          const installation = payload.installation as { id?: number } | undefined;
          const action = String(payload.action ?? '');
          const repos = (payload.repositories ??
            payload.repositories_added ??
            []) as Array<{ id: number; full_name: string; private?: boolean }>;

          if (installation?.id && Array.isArray(repos)) {
            for (const r of repos) {
              if (r.private) continue;
              const [owner, name] = (r.full_name || '').split('/');
              if (!owner || !name) continue;
              const dbRepo = await upsertRepository({ githubRepoId: r.id, owner, name });
              await upsertInstallation({
                installationId: installation.id,
                repositoryId: dbRepo.id,
                active: action !== 'deleted' && action !== 'suspend',
              });
            }
          }
          await updateWebhookDelivery({ deliveryId, dispatchStatus: 'processed' });
          return res.status(200).json({ status: 'installation_recorded', deliveryId });
        }

        if (eventType === 'pull_request') {
          const action = String(payload.action ?? '');
          if (!['opened', 'reopened', 'synchronize', 'ready_for_review'].includes(action)) {
            await updateWebhookDelivery({ deliveryId, dispatchStatus: 'ignored_action' });
            return res.status(200).json({ status: 'ignored_action', action });
          }

          const repoObj = payload.repository as
            | { id?: number; private?: boolean; owner?: { login?: string }; name?: string }
            | undefined;
          const prObj = payload.pull_request as { number?: number } | undefined;

          if (!repoObj || repoObj.private) {
            await updateWebhookDelivery({ deliveryId, dispatchStatus: 'rejected_private' });
            return res.status(403).json({
              error: {
                code: 'PRIVATE_REPOSITORY',
                message: 'DiffPulse processes public repositories only.',
              },
            });
          }

          const owner = repoObj.owner?.login;
          const repoName = repoObj.name;
          const pullNumber = prObj?.number;
          if (!owner || !repoName || !pullNumber) {
            await updateWebhookDelivery({ deliveryId, dispatchStatus: 'invalid_payload' });
            return res.status(400).json({
              error: { code: 'INVALID_PAYLOAD', message: 'Missing PR repository details.' },
            });
          }

          const octokit = createGitHubClient();
          const prMeta = await fetchPublicPrMetadata(octokit, owner, repoName, pullNumber);
          const dbRepo = await upsertRepository({
            githubRepoId: prMeta.githubRepoId,
            owner: prMeta.owner,
            name: prMeta.repo,
          });
          const aiModel = getConfiguredGeminiModel();
          const cacheKey = buildReportCacheKey({
            repositoryId: prMeta.githubRepoId,
            prNumber: prMeta.pullNumber,
            baseSha: prMeta.baseSha,
            headSha: prMeta.headSha,
            mergeBaseSha: prMeta.mergeBaseSha,
            analyzerVersion: ANALYZER_VERSION,
            aiEnabled: true,
            aiModel,
          });

          const { report, created } = await findOrCreateReportByCacheKey({
            repositoryId: dbRepo.id,
            userUid: null,
            prNumber: prMeta.pullNumber,
            prTitle: prMeta.title,
            prUrl: prMeta.htmlUrl,
            headSha: prMeta.headSha,
            baseSha: prMeta.baseSha,
            mergeBaseSha: prMeta.mergeBaseSha,
            analyzerVersion: ANALYZER_VERSION,
            aiEnabled: true,
            aiModel,
            cacheKey,
          });

          if (created || report.status === 'queued') {
            enqueueAnalysisJob({ reportId: report.id, prMeta, aiEnabled: true });
          }

          await updateWebhookDelivery({
            deliveryId,
            dispatchStatus: 'dispatched',
            reportId: report.id,
          });

          return res.status(202).json({
            reportId: report.id,
            status: report.status,
            cached: !created,
          });
        }

        await updateWebhookDelivery({ deliveryId, dispatchStatus: 'ignored_event' });
        return res.status(200).json({ status: 'ignored_event', eventType });
      } catch (error) {
        console.error('Webhook processing error:', error);
        return res.status(500).json({
          error: { code: 'WEBHOOK_ERROR', message: 'Failed to process webhook event.' },
        });
      }
    }
  );

  // Standard JSON parser for all remaining API routes
  app.use('/api', express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'diffpulse',
      analyzerVersion: ANALYZER_VERSION,
      aiModel: getConfiguredGeminiModel(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/demo', (_req, res) => {
    res.json(DEMO_REPORT_RESPONSE);
  });

  app.post('/api/webhook/verify-demo', (req, res) => {
    const parsed = VerifyWebhookDemoSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_INPUT', message: 'Provide payload JSON and a test secret.' },
      });
    }
    const raw = Buffer.from(parsed.data.payload, 'utf8');
    const computedSignature =
      'sha256=' + createHmac('sha256', parsed.data.secret).update(raw).digest('hex');
    const verified = parsed.data.signature
      ? verifyGitHubWebhookSignature(raw, parsed.data.signature, parsed.data.secret)
      : verifyGitHubWebhookSignature(raw, computedSignature, parsed.data.secret);

    res.json({
      computedSignature,
      verified,
    });
  });

  app.post('/api/analyze', optionalAuth, async (req: AuthRequest, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAnalyzeRateLimit(clientIp)) {
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many analysis requests. Please wait a minute and try again.',
        },
      });
    }

    const parsedBody = AnalyzeBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      return res.status(400).json({
        error: {
          code: 'INVALID_REQUEST',
          message: 'Please enter a valid GitHub Pull Request URL.',
        },
      });
    }

    const prRef = parseGitHubPrUrl(parsedBody.data.prUrl);
    if (!prRef) {
      return res.status(400).json({
        error: {
          code: 'INVALID_GITHUB_URL',
          message:
            'Only public GitHub Pull Request URLs matching https://github.com/owner/repo/pull/123 are accepted.',
        },
      });
    }

    const aiEnabled = Boolean(parsedBody.data.enableAI);
    const aiModel = aiEnabled ? getConfiguredGeminiModel() : null;

    try {
      const octokit = createGitHubClient();
      const prMeta = await fetchPublicPrMetadata(
        octokit,
        prRef.owner,
        prRef.repo,
        prRef.pullNumber
      );

      const dbRepo = await upsertRepository({
        githubRepoId: prMeta.githubRepoId,
        owner: prMeta.owner,
        name: prMeta.repo,
      });

      const cacheKey = buildReportCacheKey({
        repositoryId: prMeta.githubRepoId,
        prNumber: prMeta.pullNumber,
        baseSha: prMeta.baseSha,
        headSha: prMeta.headSha,
        mergeBaseSha: prMeta.mergeBaseSha,
        analyzerVersion: ANALYZER_VERSION,
        aiEnabled,
        aiModel,
      });

      const { report, created } = await findOrCreateReportByCacheKey({
        repositoryId: dbRepo.id,
        userUid: req.user?.uid ?? null,
        prNumber: prMeta.pullNumber,
        prTitle: prMeta.title,
        prUrl: prMeta.htmlUrl,
        headSha: prMeta.headSha,
        baseSha: prMeta.baseSha,
        mergeBaseSha: prMeta.mergeBaseSha,
        analyzerVersion: ANALYZER_VERSION,
        aiEnabled,
        aiModel,
        cacheKey,
      });

      // If a previous identical report failed, allow retry
      if (!created && report.status === 'failed') {
        const retried = await resetFailedReportForRetry(report.id);
        if (retried) {
          enqueueAnalysisJob({ reportId: report.id, prMeta, aiEnabled });
          return res.status(202).json({
            reportId: report.id,
            status: 'queued',
            cached: false,
          });
        }
      }

      if (created) {
        enqueueAnalysisJob({ reportId: report.id, prMeta, aiEnabled });
        return res.status(202).json({
          reportId: report.id,
          status: 'queued',
          cached: false,
        });
      }

      const isCompleted = report.status === 'completed' || report.status === 'partial';
      if (report.status === 'queued') {
        enqueueAnalysisJob({ reportId: report.id, prMeta, aiEnabled });
      }

      return res.status(isCompleted ? 200 : 202).json({
        reportId: report.id,
        status: report.status,
        cached: isCompleted,
      });
    } catch (error) {
      if (error instanceof AnalysisBoundError) {
        return res.status(error.httpStatus).json({
          error: {
            code: error.code,
            message: error.message,
          },
        });
      }
      console.error('POST /api/analyze error:', error);
      return res.status(500).json({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Unable to start pull request analysis right now.',
        },
      });
    }
  });

  app.get('/api/reports/recent', async (_req, res) => {
    try {
      const items = await listRecentPublicReports(8);
      res.json({ reports: items });
    } catch (error) {
      console.error('GET /api/reports/recent error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Could not load recent reports.' },
      });
    }
  });

  app.get('/api/me/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const items = await listUserReports(req.user!.uid, 25);
      res.json({ reports: items });
    } catch (error) {
      console.error('GET /api/me/reports error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Could not load your saved reports.' },
      });
    }
  });

  app.get('/api/reports/:id/status', async (req, res) => {
    const id = req.params.id;
    if (id === 'demo') {
      return res.json({
        status: 'completed',
        stage: 'completed',
        progress: 100,
        readinessScore: DEMO_REPORT_RESPONSE.readinessScore,
      });
    }
    if (!UUID_RE.test(id)) {
      return res.status(400).json({
        error: { code: 'INVALID_REPORT_ID', message: 'Invalid report identifier.' },
      });
    }
    try {
      const status = await getReportStatusById(id);
      if (!status) {
        return res.status(404).json({
          error: { code: 'REPORT_NOT_FOUND', message: 'Report not found.' },
        });
      }
      res.json({
        status: status.status,
        stage: status.currentStage,
        progress: status.progress,
        readinessScore: status.readinessScore,
        errorCode: status.errorCode,
        errorMessage: status.errorMessage,
      });
    } catch (error) {
      console.error('GET /api/reports/:id/status error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Could not load report status.' },
      });
    }
  });

  app.get('/api/reports/:id', optionalAuth, async (req: AuthRequest, res) => {
    const id = req.params.id;
    if (id === 'demo') {
      return res.json(DEMO_REPORT_RESPONSE);
    }
    if (!UUID_RE.test(id)) {
      return res.status(400).json({
        error: { code: 'INVALID_REPORT_ID', message: 'Invalid report identifier.' },
      });
    }
    try {
      const found = await getReportById(id);
      if (!found) {
        return res.status(404).json({
          error: { code: 'REPORT_NOT_FOUND', message: 'Report not found or expired.' },
        });
      }

      if (found.report.expiresAt && found.report.expiresAt.getTime() < Date.now()) {
        return res.status(410).json({
          error: {
            code: 'REPORT_EXPIRED',
            message: 'This report has passed its 30-day retention window. Re-submit the PR URL to generate a fresh report.',
          },
        });
      }

      const payload: ReportRecordResponse = {
        id: found.report.id,
        prUrl: found.report.prUrl,
        prTitle: found.report.prTitle,
        prNumber: found.report.prNumber,
        owner: found.repository.owner,
        repo: found.repository.name,
        headSha: found.report.headSha,
        baseSha: found.report.baseSha,
        status: found.report.status as ReportStatus,
        currentStage: found.report.currentStage as WorkflowStage | null,
        progress: found.report.progress,
        readinessScore: found.report.readinessScore,
        aiEnabled: found.report.aiEnabled,
        aiModel: found.report.aiModel,
        errorCode: found.report.errorCode,
        errorMessage: found.report.errorMessage,
        result: (found.report.result as AnalysisResultPayload | null) ?? null,
        createdAt: found.report.createdAt.toISOString(),
        completedAt: found.report.completedAt ? found.report.completedAt.toISOString() : null,
        expiresAt: found.report.expiresAt ? found.report.expiresAt.toISOString() : null,
        canDelete: Boolean(req.user?.uid && found.report.userUid === req.user.uid),
      };

      res.json(payload);
    } catch (error) {
      console.error('GET /api/reports/:id error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Could not retrieve report.' },
      });
    }
  });

  app.delete('/api/reports/:id', requireAuth, async (req: AuthRequest, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      return res.status(400).json({
        error: { code: 'INVALID_REPORT_ID', message: 'Invalid report identifier.' },
      });
    }
    try {
      const deleted = await deleteReportByOwner(id, req.user!.uid);
      if (!deleted) {
        return res.status(404).json({
          error: {
            code: 'FORBIDDEN_OR_NOT_FOUND',
            message: 'Report not found or you do not have permission to remove it.',
          },
        });
      }
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('DELETE /api/reports/:id error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Failed to delete report.' },
      });
    }
  });

  app.post('/api/feedback', optionalAuth, async (req: AuthRequest, res) => {
    const parsed = FeedbackBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: { code: 'INVALID_FEEDBACK', message: 'Valid reportId and helpful flag are required.' },
      });
    }
    try {
      const saved = await insertFeedback({
        reportId: parsed.data.reportId,
        userUid: req.user?.uid ?? null,
        helpful: parsed.data.helpful,
        message: parsed.data.message?.trim() || null,
      });
      res.status(201).json({ id: saved.id, recorded: true });
    } catch (error) {
      console.error('POST /api/feedback error:', error);
      res.status(500).json({
        error: { code: 'DB_ERROR', message: 'Could not save feedback.' },
      });
    }
  });

  // Mount Vite middleware in dev or serve production dist bundle
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DiffPulse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DiffPulse server:', err);
  process.exit(1);
});
