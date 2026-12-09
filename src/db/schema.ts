import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const repositories = pgTable('repositories', {
  id: uuid('id').defaultRandom().primaryKey(),
  githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull().unique(),
  owner: text('owner').notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
    prNumber: integer('pr_number').notNull(),
    prTitle: text('pr_title'),
    prUrl: text('pr_url').notNull(),
    headSha: text('head_sha').notNull(),
    baseSha: text('base_sha').notNull(),
    mergeBaseSha: text('merge_base_sha'),
    analyzerVersion: text('analyzer_version').notNull(),
    aiEnabled: boolean('ai_enabled').notNull().default(false),
    aiModel: text('ai_model'),
    cacheKey: text('cache_key').notNull().unique(),
    status: text('status').notNull().default('queued'),
    currentStage: text('current_stage'),
    progress: integer('progress').notNull().default(0),
    readinessScore: integer('readiness_score'),
    result: jsonb('result'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    securityCheckedAt: timestamp('security_checked_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('reports_repo_pr_idx').on(table.repositoryId, table.prNumber),
    index('reports_status_idx').on(table.status, table.createdAt),
    index('reports_user_uid_idx').on(table.userUid, table.createdAt),
  ]
);

export const installations = pgTable(
  'installations',
  {
    installationId: bigint('installation_id', { mode: 'number' }).notNull(),
    repositoryId: uuid('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.installationId, table.repositoryId] })]
);

export const webhookDeliveries = pgTable('webhook_deliveries', {
  deliveryId: text('delivery_id').primaryKey(),
  eventType: text('event_type').notNull(),
  dispatchStatus: text('dispatch_status').notNull().default('pending'),
  reportId: uuid('report_id').references(() => reports.id, { onDelete: 'set null' }),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
});

export const feedback = pgTable('feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportId: uuid('report_id')
    .notNull()
    .references(() => reports.id, { onDelete: 'cascade' }),
  userUid: text('user_uid').references(() => users.uid, { onDelete: 'set null' }),
  helpful: boolean('helpful').notNull(),
  message: text('message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const repositoriesRelations = relations(repositories, ({ many }) => ({
  reports: many(reports),
  installations: many(installations),
}));

export const reportsRelations = relations(reports, ({ one, many }) => ({
  repository: one(repositories, {
    fields: [reports.repositoryId],
    references: [repositories.id],
  }),
  user: one(users, {
    fields: [reports.userUid],
    references: [users.uid],
  }),
  feedbackEntries: many(feedback),
  webhookDeliveries: many(webhookDeliveries),
}));

export const feedbackRelations = relations(feedback, ({ one }) => ({
  report: one(reports, {
    fields: [feedback.reportId],
    references: [reports.id],
  }),
}));
