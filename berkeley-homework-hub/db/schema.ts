import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const courses = sqliteTable('courses', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  sourceType: text('source_type').notNull(),
  sourceUrl: text('source_url').notNull(),
  instructor: text('instructor').notNull().default(''),
  platform: text('platform').notNull().default(''),
  term: text('term').notNull().default('Fall 2026'),
  accent: text('accent').notNull().default('blue'),
  syncStatus: text('sync_status').notNull().default('ready'),
  lastSyncedAt: text('last_synced_at'),
  createdAt: text('created_at').notNull(),
}, (table) => [
  index('idx_courses_user_id').on(table.userId),
  uniqueIndex('idx_courses_user_code').on(table.userId, table.code),
]);

export const assignments = sqliteTable('assignments', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  courseId: text('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  kind: text('kind').notNull(),
  dueAt: text('due_at').notNull(),
  status: text('status').notNull().default('open'),
  sourceUrl: text('source_url'),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_assignments_user_due').on(table.userId, table.dueAt),
  index('idx_assignments_course_id').on(table.courseId),
  index('idx_assignments_open').on(table.userId, table.status),
]);

export const integrations = sqliteTable('integrations', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  provider: text('provider').notNull(),
  status: text('status').notNull().default('available'),
  createdAt: text('created_at').notNull(),
}, (table) => [uniqueIndex('idx_integrations_user_provider').on(table.userId, table.provider)]);

export const courseRequests = sqliteTable('course_requests', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull().default(''),
  instructor: text('instructor').notNull().default(''),
  section: text('section').notNull().default(''),
  website: text('website'),
  status: text('status').notNull().default('searching'),
  sourceUrl: text('source_url'),
  platform: text('platform'),
  message: text('message').notNull().default(''),
  evidenceUrls: text('evidence_urls').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  index('idx_course_requests_user_created').on(table.userId, table.createdAt),
  index('idx_course_requests_code_status').on(table.code, table.status),
]);

export const calendarFeeds = sqliteTable('calendar_feeds', {
  token: text('token').primaryKey(),
  userId: text('user_id').notNull(),
  createdAt: text('created_at').notNull(),
  lastAccessedAt: text('last_accessed_at'),
  revokedAt: text('revoked_at'),
}, (table) => [uniqueIndex('idx_calendar_feeds_user').on(table.userId)]);

export const googleCalendarConnections = sqliteTable('google_calendar_connections', {
  userId: text('user_id').primaryKey(),
  encryptedRefreshToken: text('encrypted_refresh_token').notNull(),
  googleEmail: text('google_email'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  lastSyncedAt: text('last_synced_at'),
});

export const googleOauthStates = sqliteTable('google_oauth_states', {
  state: text('state').primaryKey(),
  userId: text('user_id').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
}, (table) => [index('idx_google_oauth_states_user').on(table.userId)]);

export type Course = typeof courses.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;
