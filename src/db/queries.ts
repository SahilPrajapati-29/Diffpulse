import { and, desc, eq, gt } from 'drizzle-orm';
import { db } from './index.ts';
import {
  feedback,
  installations,
  reports,
  repositories,
  webhookDeliveries,
} from './schema.ts';
import type { AnalysisResultPayload, ReportStatus, WorkflowStage } from '../types/report.ts';

export async function upsertRepository(params: {
  githubRepoId: number;
  owner: string;
  name: string;
}) {
  try {
    const [repo] = await db
      .insert(repositories)
      .values({
        githubRepoId: params.githubRepoId,
        owner: params.owner,
        name: params.name,
      })
      .onConflictDoUpdate({
        target: repositories.githubRepoId,
        set: {
          owner: params.owner,
          name: params.name,
        },
      })
      .returning();
    return repo;
  } catch (error) {
    console.error('Database upsertRepository failed:', error);
    throw new Error('Failed to store repository metadata.', { cause: error });
  }
}

export async function findOrCreateReportByCacheKey(params: {
  repositoryId: string;
  userUid: string | null;
  prNumber: number;
  prTitle: string;
  prUrl: string;
  headSha: string;
  baseSha: string;
  mergeBaseSha: string | null;
  analyzerVersion: string;
  aiEnabled: boolean;
  aiModel: string | null;
  cacheKey: string;
}) {
  try {
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const inserted = await db
      .insert(reports)
      .values({
        repositoryId: params.repositoryId,
        userUid: params.userUid,
        prNumber: params.prNumber,
        prTitle: params.prTitle,
        prUrl: params.prUrl,
        headSha: params.headSha,
        baseSha: params.baseSha,
        mergeBaseSha: params.mergeBaseSha,
        analyzerVersion: params.analyzerVersion,
        aiEnabled: params.aiEnabled,
        aiModel: params.aiModel,
        cacheKey: params.cacheKey,
        status: 'queued',
        currentStage: 'queued',
        progress: 5,
        expiresAt,
      })
      .onConflictDoNothing({ target: reports.cacheKey })
      .returning();

    if (inserted.length > 0) {
      return { report: inserted[0], created: true };
    }

    const existing = await db
      .select()
      .from(reports)
      .where(eq(reports.cacheKey, params.cacheKey))
      .limit(1);

    if (existing.length === 0) {
      throw new Error('Report record disappeared after cache conflict.');
    }

    return { report: existing[0], created: false };
  } catch (error) {
    console.error('Database findOrCreateReportByCacheKey failed:', error);
    throw new Error('Failed to create or look up report job.', { cause: error });
  }
}

export async function resetFailedReportForRetry(reportId: string) {
  try {
    const [updated] = await db
      .update(reports)
      .set({
        status: 'queued',
        currentStage: 'queued',
        progress: 5,
        errorCode: null,
        errorMessage: null,
      })
      .where(and(eq(reports.id, reportId), eq(reports.status, 'failed')))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Database resetFailedReportForRetry failed:', error);
    throw new Error('Failed to retry report job.', { cause: error });
  }
}

export async function updateReportProgress(
  reportId: string,
  status: ReportStatus,
  currentStage: WorkflowStage,
  progress: number
) {
  try {
    await db
      .update(reports)
      .set({
        status,
        currentStage,
        progress: Math.max(0, Math.min(100, Math.round(progress))),
      })
      .where(eq(reports.id, reportId));
  } catch (error) {
    console.error('Database updateReportProgress failed:', error);
  }
}

export async function completeReport(params: {
  reportId: string;
  status: 'completed' | 'partial';
  readinessScore: number | null;
  result: AnalysisResultPayload;
}) {
  try {
    await db
      .update(reports)
      .set({
        status: params.status,
        currentStage: 'completed',
        progress: 100,
        readinessScore: params.readinessScore,
        result: params.result,
        securityCheckedAt: new Date(),
        completedAt: new Date(),
        errorCode: null,
        errorMessage: null,
      })
      .where(eq(reports.id, params.reportId));
  } catch (error) {
    console.error('Database completeReport failed:', error);
    throw new Error('Failed to save completed report.', { cause: error });
  }
}

export async function failReport(
  reportId: string,
  errorCode: string,
  errorMessage: string
) {
  try {
    await db
      .update(reports)
      .set({
        status: 'failed',
        currentStage: 'failed',
        errorCode,
        errorMessage,
        completedAt: new Date(),
      })
      .where(eq(reports.id, reportId));
  } catch (error) {
    console.error('Database failReport failed:', error);
  }
}

export async function getReportById(reportId: string) {
  try {
    const rows = await db
      .select({
        report: reports,
        repository: repositories,
      })
      .from(reports)
      .innerJoin(repositories, eq(reports.repositoryId, repositories.id))
      .where(eq(reports.id, reportId))
      .limit(1);

    if (rows.length === 0) return null;
    return rows[0];
  } catch (error) {
    console.error('Database getReportById failed:', error);
    throw new Error('Failed to retrieve report.', { cause: error });
  }
}

export async function getReportStatusById(reportId: string) {
  try {
    const rows = await db
      .select({
        id: reports.id,
        status: reports.status,
        currentStage: reports.currentStage,
        progress: reports.progress,
        errorCode: reports.errorCode,
        errorMessage: reports.errorMessage,
        readinessScore: reports.readinessScore,
        completedAt: reports.completedAt,
      })
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database getReportStatusById failed:', error);
    throw new Error('Failed to retrieve report status.', { cause: error });
  }
}

export async function listRecentPublicReports(limitCount = 8) {
  try {
    const now = new Date();
    const rows = await db
      .select({
        id: reports.id,
        prNumber: reports.prNumber,
        prTitle: reports.prTitle,
        prUrl: reports.prUrl,
        status: reports.status,
        readinessScore: reports.readinessScore,
        aiEnabled: reports.aiEnabled,
        createdAt: reports.createdAt,
        owner: repositories.owner,
        repo: repositories.name,
      })
      .from(reports)
      .innerJoin(repositories, eq(reports.repositoryId, repositories.id))
      .where(gt(reports.expiresAt, now))
      .orderBy(desc(reports.createdAt))
      .limit(limitCount);
    return rows;
  } catch (error) {
    console.error('Database listRecentPublicReports failed:', error);
    throw new Error('Failed to fetch recent reports.', { cause: error });
  }
}

export async function listUserReports(userUid: string, limitCount = 25) {
  try {
    const rows = await db
      .select({
        id: reports.id,
        prNumber: reports.prNumber,
        prTitle: reports.prTitle,
        prUrl: reports.prUrl,
        status: reports.status,
        readinessScore: reports.readinessScore,
        aiEnabled: reports.aiEnabled,
        createdAt: reports.createdAt,
        owner: repositories.owner,
        repo: repositories.name,
      })
      .from(reports)
      .innerJoin(repositories, eq(reports.repositoryId, repositories.id))
      .where(eq(reports.userUid, userUid))
      .orderBy(desc(reports.createdAt))
      .limit(limitCount);
    return rows;
  } catch (error) {
    console.error('Database listUserReports failed:', error);
    throw new Error('Failed to fetch your saved reports.', { cause: error });
  }
}

export async function deleteReportByOwner(reportId: string, userUid: string) {
  try {
    const deleted = await db
      .delete(reports)
      .where(and(eq(reports.id, reportId), eq(reports.userUid, userUid)))
      .returning({ id: reports.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database deleteReportByOwner failed:', error);
    throw new Error('Failed to delete report.', { cause: error });
  }
}

export async function insertFeedback(params: {
  reportId: string;
  userUid: string | null;
  helpful: boolean;
  message: string | null;
}) {
  try {
    const [row] = await db
      .insert(feedback)
      .values({
        reportId: params.reportId,
        userUid: params.userUid,
        helpful: params.helpful,
        message: params.message,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database insertFeedback failed:', error);
    throw new Error('Failed to record feedback.', { cause: error });
  }
}

export async function recordWebhookDelivery(params: {
  deliveryId: string;
  eventType: string;
}) {
  try {
    const inserted = await db
      .insert(webhookDeliveries)
      .values({
        deliveryId: params.deliveryId,
        eventType: params.eventType,
        dispatchStatus: 'pending',
      })
      .onConflictDoNothing({ target: webhookDeliveries.deliveryId })
      .returning();
    return { isDuplicate: inserted.length === 0 };
  } catch (error) {
    console.error('Database recordWebhookDelivery failed:', error);
    throw new Error('Failed to persist webhook delivery.', { cause: error });
  }
}

export async function updateWebhookDelivery(params: {
  deliveryId: string;
  dispatchStatus: string;
  reportId?: string | null;
}) {
  try {
    await db
      .update(webhookDeliveries)
      .set({
        dispatchStatus: params.dispatchStatus,
        reportId: params.reportId ?? null,
      })
      .where(eq(webhookDeliveries.deliveryId, params.deliveryId));
  } catch (error) {
    console.error('Database updateWebhookDelivery failed:', error);
  }
}

export async function upsertInstallation(params: {
  installationId: number;
  repositoryId: string;
  active: boolean;
}) {
  try {
    await db
      .insert(installations)
      .values({
        installationId: params.installationId,
        repositoryId: params.repositoryId,
        active: params.active,
      })
      .onConflictDoUpdate({
        target: [installations.installationId, installations.repositoryId],
        set: { active: params.active },
      });
  } catch (error) {
    console.error('Database upsertInstallation failed:', error);
  }
}
