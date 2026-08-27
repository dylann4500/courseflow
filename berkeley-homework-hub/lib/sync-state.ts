import type { database } from './database';
import type { DashboardData, SyncNotification } from './types';
import { findSyncChanges, snapshotOf, type SyncSnapshot } from './sync-changes.ts';
import { createHash, timingSafeEqual } from 'node:crypto';

type DB = ReturnType<typeof database>;
export type SyncLease = { userId: string; token: string };
const schemas = new WeakMap<DB, Promise<void>>();

export function validCronAuthorization(header: string | null, secret: string | undefined) {
  if (!secret || secret.length < 32 || !header || header.length > 1024) return false;
  const actual = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createSyncState(db: DB) {
  async function ensure() {
    if (!schemas.has(db)) schemas.set(db, db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS sync_jobs (
        user_id TEXT PRIMARY KEY, requested_at TIMESTAMPTZ, retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        lease_token TEXT, lease_until TIMESTAMPTZ, last_started_at TIMESTAMPTZ,
        last_completed_at TIMESTAMPTZ, last_error TEXT, attempts INTEGER NOT NULL DEFAULT 0
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS sync_observations (
        user_id TEXT PRIMARY KEY, version TEXT NOT NULL, snapshot TEXT NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS sync_notifications (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, event_key TEXT NOT NULL, kind TEXT NOT NULL,
        course_code TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), read_at TIMESTAMPTZ,
        UNIQUE(user_id,event_key)
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sync_notifications_user ON sync_notifications(user_id,read_at,created_at)'),
    ]).then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }
  async function initialize(userId: string, data: DashboardData) {
    await ensure();
    await db.prepare('INSERT INTO sync_observations (user_id,version,snapshot) VALUES (?,?,?) ON CONFLICT DO NOTHING')
      .bind(userId, crypto.randomUUID(), JSON.stringify(snapshotOf(data))).run();
  }
  async function enqueue(userId: string, automatic = false) {
    await ensure();
    return db.prepare(`INSERT INTO sync_jobs (user_id,requested_at) VALUES (?,NOW()) ON CONFLICT(user_id) DO UPDATE
      SET requested_at=COALESCE(sync_jobs.requested_at,NOW()),retry_at=CASE WHEN ? THEN sync_jobs.retry_at ELSE NOW() END
      WHERE NOT ? OR sync_jobs.last_completed_at IS NULL OR sync_jobs.last_completed_at < NOW() - INTERVAL '15 minutes' RETURNING user_id`)
      .bind(userId, automatic, automatic).first();
  }
  async function enqueueAll() {
    await ensure();
    // Only actual accounts with connected classes are eligible; no preview users or seed identities.
    await db.prepare(`INSERT INTO sync_jobs (user_id,requested_at)
      SELECT DISTINCT user_id,NOW() FROM courses
      ON CONFLICT(user_id) DO UPDATE SET requested_at=COALESCE(sync_jobs.requested_at,NOW()),
      retry_at=CASE WHEN sync_jobs.requested_at IS NULL THEN NOW() ELSE sync_jobs.retry_at END
      WHERE sync_jobs.requested_at IS NOT NULL OR sync_jobs.last_completed_at IS NULL OR sync_jobs.last_completed_at < NOW() - INTERVAL '15 minutes'`).run();
  }
  async function claim(userId?: string): Promise<SyncLease | null> {
    await ensure();
    const token = crypto.randomUUID();
    return db.prepare(`WITH candidate AS (
      SELECT user_id FROM sync_jobs WHERE requested_at IS NOT NULL AND retry_at <= NOW()
      AND (lease_until IS NULL OR lease_until < NOW()) ${userId ? 'AND user_id = ?' : ''}
      ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE sync_jobs j SET lease_token = ?,lease_until = NOW() + INTERVAL '7 minutes',last_started_at = NOW(),attempts = attempts + 1
      FROM candidate c WHERE j.user_id = c.user_id RETURNING j.user_id AS userId,j.lease_token AS token`)
      .bind(...(userId ? [userId, token] : [token])).first<SyncLease>();
  }
  async function finish(lease: SyncLease, data: DashboardData, google: string) {
    await initialize(lease.userId, data);
    const previous = await db.prepare('SELECT version,snapshot FROM sync_observations WHERE user_id = ?').bind(lease.userId).first<{ version: string; snapshot: string }>();
    const snapshot = snapshotOf(data, google);
    const notices = findSyncChanges(JSON.parse(previous!.snapshot) as SyncSnapshot, snapshot);
    const version = crypto.randomUUID();
    const gate = 'EXISTS (SELECT 1 FROM sync_jobs WHERE user_id = ? AND lease_token = ? AND lease_until > NOW())';
    const queries = [db.prepare(`SELECT user_id FROM sync_jobs WHERE user_id = ? AND lease_token = ? AND lease_until > NOW() FOR UPDATE`).bind(lease.userId, lease.token),
      db.prepare(`UPDATE sync_observations SET snapshot = ?,version = ? WHERE user_id = ? AND version = ? AND ${gate} RETURNING user_id`)
        .bind(JSON.stringify(snapshot), version, lease.userId, previous!.version, lease.userId, lease.token)];
    for (const [index, notice] of notices.entries()) {
      const key = createHash('sha256').update(`${previous!.version}:${index}:${JSON.stringify(notice)}`).digest('hex');
      queries.push(db.prepare(`INSERT INTO sync_notifications (id,user_id,event_key,kind,course_code,title,message)
        SELECT ?,?,?,?,?,?,? WHERE ${gate} AND EXISTS (SELECT 1 FROM sync_observations WHERE user_id = ? AND version = ?) ON CONFLICT DO NOTHING`)
        .bind(crypto.randomUUID(), lease.userId, key, notice.kind, notice.courseCode, notice.title, notice.message, lease.userId, lease.token, lease.userId, version));
    }
    const issue = google === 'failed' ? 'Google Calendar needs attention.' : data.courses.some(c => c.syncStatus === 'needs_attention') ? 'One or more sources need attention. Saved work is retained.' : null;
    queries.push(db.prepare(`UPDATE sync_jobs SET requested_at=NULL,lease_token=NULL,lease_until=NULL,last_completed_at=NOW(),last_error=?,retry_at=NOW(),attempts=0
      WHERE user_id = ? AND lease_token = ? AND lease_until > NOW()`).bind(issue, lease.userId, lease.token));
    // Bound retained, already-read history. Unread alerts are never silently discarded.
    queries.push(db.prepare("DELETE FROM sync_notifications WHERE user_id = ? AND read_at < NOW() - INTERVAL '90 days'").bind(lease.userId));
    const result = await db.transaction(queries);
    if (!Array.isArray(result[0]) || !result[0].length) throw new Error('Sync lease expired.');
    return notices.length;
  }
  async function fail(lease: SyncLease) {
    await db.prepare(`UPDATE sync_jobs SET lease_token=NULL,lease_until=NULL,retry_at=NOW() + INTERVAL '15 minutes',
      last_error='Sync was interrupted. Saved assignments are retained; another check is queued.' WHERE user_id = ? AND lease_token = ?`)
      .bind(lease.userId, lease.token).run();
  }
  async function view(userId: string) {
    await ensure();
    const [notifications, count, job] = await Promise.all([
      db.prepare('SELECT id,kind,course_code AS courseCode,title,message,created_at AS createdAt FROM sync_notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC,id LIMIT 50').bind(userId).all<SyncNotification>(),
      db.prepare('SELECT COUNT(*) AS count FROM sync_notifications WHERE user_id = ? AND read_at IS NULL').bind(userId).first<{ count: number }>(),
      db.prepare(`SELECT last_completed_at AS lastCompletedAt,last_started_at AS lastStartedAt,last_error AS lastError,
        (lease_until > NOW()) AS running,(requested_at IS NOT NULL) AS queued FROM sync_jobs WHERE user_id = ?`).bind(userId).first<{ lastCompletedAt: string | null; lastStartedAt: string | null; lastError: string | null; running: boolean; queued: boolean }>(),
    ]);
    return { notifications: notifications.results, updates: Number(count?.count ?? 0), syncInfo: { lastCompletedAt: job?.lastCompletedAt ?? null, lastError: job?.lastError ?? null, running: !!job?.running, queued: !!job?.queued } };
  }
  async function dismiss(userId: string, ids: string[]) {
    await ensure();
    if (!Array.isArray(ids) || ids.length > 50 || !ids.length || ids.some(id => typeof id !== 'string' || id.length > 100)) throw new Error('Choose notifications to dismiss.');
    await db.prepare(`UPDATE sync_notifications SET read_at=NOW() WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(userId, ...ids).run();
  }
  async function pendingCount() {
    return Number((await db.prepare('SELECT COUNT(*) AS count FROM sync_jobs WHERE requested_at IS NOT NULL').first<{ count: number }>())?.count ?? 0);
  }
  return { ensure, initialize, enqueue, enqueueAll, claim, finish, fail, view, dismiss, pendingCount };
}
