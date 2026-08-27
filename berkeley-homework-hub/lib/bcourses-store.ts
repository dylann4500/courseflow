import type { database } from './database';
import { BcoursesError, bcoursesAssignmentId, fetchBcoursesFeed, validateBcoursesFeedUrl, type FeedCourse, type ParsedBcoursesFeed } from './bcourses-feed.ts';
import { encryptFeedUrl, decryptFeedUrl } from './bcourses-crypto.ts';
import { normalizeCourseCode } from './course-catalog.ts';
import { prefersBcourses } from './source-priority.ts';

type DB = ReturnType<typeof database>;
type Connection = { encryptedUrl: string; revision: string; snapshot: string; lastSyncedAt: string | null; lastError: string | null };
type SavedCourse = { id: string; code: string; name: string; sourceUrl: string; sourceType: string; syncStatus: string; term: string };
export type BcoursesState = { configured: boolean; connected: boolean; lastSyncedAt: string | null; lastError: string | null; courses: (FeedCourse & { selected: boolean })[]; skipped: number; ignoredEvents: number; truncated: boolean };
const schemas = new WeakMap<DB, Promise<void>>();
const courseKey = (course: SavedCourse) => course.sourceUrl.match(/\/courses\/(\d+)$/)?.[1];
const selectedKeys = (courses: SavedCourse[]) => courses.filter(course => course.sourceType === 'bcourses').map(courseKey).filter((key): key is string => !!key);

// Factory permits isolated Postgres integration tests without touching users' Neon data.
export function createBcoursesService(db: DB, secret: string, readFeed = fetchBcoursesFeed) {
  async function ensure() {
    if (!schemas.has(db)) schemas.set(db, db.prepare(`CREATE TABLE IF NOT EXISTS bcourses_connections (
      user_id TEXT PRIMARY KEY NOT NULL, encrypted_feed_url TEXT NOT NULL, revision TEXT NOT NULL,
      snapshot TEXT NOT NULL, last_synced_at TEXT, last_error TEXT, created_at TEXT NOT NULL
    )`).run().then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }
  async function connection(userId: string) {
    await ensure();
    return db.prepare('SELECT encrypted_feed_url AS encryptedUrl,revision,snapshot,last_synced_at AS lastSyncedAt,last_error AS lastError FROM bcourses_connections WHERE user_id = ?')
      .bind(userId).first<Connection>();
  }
  async function savedCourses(userId: string) {
    return (await db.prepare('SELECT id,code,name,source_url AS sourceUrl,source_type AS sourceType,sync_status AS syncStatus,term FROM courses WHERE user_id = ?').bind(userId).all<SavedCourse>()).results;
  }
  function configured() { return secret.length >= 32; }
  function requireConfig() { if (!configured()) throw new BcoursesError('Feed encryption is not configured. The site owner must set GOOGLE_TOKEN_ENCRYPTION_KEY to a secret of at least 32 characters.'); }
  function decrypt(row: Connection, userId: string) {
    requireConfig();
    try { return decryptFeedUrl(row.encryptedUrl, userId, secret); }
    catch { throw new BcoursesError('Your saved feed could not be unlocked. Paste a fresh Calendar Feed link to reconnect.'); }
  }

  async function status(userId: string): Promise<BcoursesState> {
    const row = await connection(userId);
    if (!row) return { configured: configured(), connected: false, courses: [], lastSyncedAt: null, lastError: null, skipped: 0, ignoredEvents: 0, truncated: false };
    const saved = (await savedCourses(userId)).filter(course => course.sourceType === 'bcourses');
    const selected = new Set(selectedKeys(saved));
    const snapshot = JSON.parse(row.snapshot) as Omit<ParsedBcoursesFeed, 'assignments' | 'cancelled'>;
    const available = new Map(snapshot.courses.map(course => [course.key, course]));
    // Keep selections manageable even if Canvas stops including a course in its rolling feed.
    for (const course of saved) {
      const key = courseKey(course);
      if (key && !available.has(key)) available.set(key, { key, code: course.code, name: course.name, sourceUrl: course.sourceUrl, assignmentCount: 0 });
    }
    return { configured: configured(), connected: true, lastSyncedAt: row.lastSyncedAt, lastError: row.lastError,
      courses: [...available.values()].map(course => ({ ...course, selected: selected.has(course.key) })), skipped: snapshot.skipped, ignoredEvents: snapshot.ignoredEvents, truncated: snapshot.truncated };
  }

  async function preview(userId: string, url?: string) {
    requireConfig();
    const row = await connection(userId);
    if (!url && !row) throw new BcoursesError('Paste your bCourses Calendar Feed link first.');
    const parsed = await readFeed(url ? validateBcoursesFeedUrl(url) : decrypt(row!, userId));
    const selected = new Set(selectedKeys(await savedCourses(userId)));
    // Deliberately exclude the feed URL and event payloads from the response.
    return { courses: parsed.courses.map(course => ({ ...course, selected: selected.has(course.key) })), skipped: parsed.skipped, ignoredEvents: parsed.ignoredEvents, truncated: parsed.truncated };
  }

  async function persist(userId: string, row: Connection | null, encryptedUrl: string, parsed: ParsedBcoursesFeed, keys: string[], changeSelection: boolean, replaceKeys: string[] = []) {
    const saved = await savedCourses(userId);
    const currentImported = saved.filter(course => course.sourceType === 'bcourses');
    const selected = new Set(keys);
    const available = new Map(parsed.courses.map(course => [course.key, course]));
    const retained = new Map(currentImported.map(course => [courseKey(course), course]));
    const replacements = new Map<string, SavedCourse>();
    if (changeSelection) {
      const codes = new Set<string>();
      for (const key of keys) {
        const item = available.get(key) ?? retained.get(key);
        if (!item) throw new BcoursesError('A selected course is no longer in this feed. Preview it again.');
        const code = normalizeCourseCode(item.code);
        if (codes.has(code)) throw new BcoursesError(`Choose only one section of ${item.code}.`);
        const other = saved.find(course => course.sourceType !== 'bcourses' && normalizeCourseCode(course.code) === code);
        if (other) {
          if (!available.has(key) || !parsed.assignments.some(assignment => assignment.courseKey === key)) throw new BcoursesError('A replacement feed must contain assignment deadlines.');
          if (!prefersBcourses(other, item.name) && !replaceKeys.includes(key)) throw new BcoursesError(`${item.code} is already connected to a verified or custom source. Confirm the switch to bCourses before saving.`);
          replacements.set(key, other);
        }
        codes.add(code);
      }
    }
    const now = new Date().toISOString();
    const revision = crypto.randomUUID();
    const snapshot = JSON.stringify({ courses: parsed.courses, skipped: parsed.skipped, ignoredEvents: parsed.ignoredEvents, truncated: parsed.truncated });
    // Compare-and-swap: a slow sync cannot restore a disconnected/replaced feed.
    const queries = [db.prepare(`INSERT INTO bcourses_connections (user_id,encrypted_feed_url,revision,snapshot,last_synced_at,last_error,created_at)
      SELECT ?,?,?,?,?,NULL,? WHERE ? OR EXISTS (SELECT 1 FROM bcourses_connections WHERE user_id = ? AND revision = ?)
      ON CONFLICT(user_id) DO UPDATE SET encrypted_feed_url=excluded.encrypted_feed_url,revision=excluded.revision,
      snapshot=excluded.snapshot,last_synced_at=excluded.last_synced_at,last_error=NULL
      WHERE bcourses_connections.revision = ? RETURNING user_id`).bind(userId, encryptedUrl, revision, snapshot, now, now, !row, userId, row?.revision ?? '', row?.revision ?? '')];
    const gate = 'EXISTS (SELECT 1 FROM bcourses_connections WHERE user_id = ? AND revision = ?)';
    if (changeSelection) {
      for (const course of currentImported) {
        if (!selected.has(courseKey(course)!)) queries.push(db.prepare(`DELETE FROM courses WHERE user_id = ? AND id = ? AND ${gate}`).bind(userId, course.id, userId, revision));
      }
    }
    for (const key of keys) {
      const item = available.get(key);
      const replaced = replacements.get(key);
      const existing = retained.get(key) ?? replaced;
      if (!item && !existing) continue;
      const id = existing?.id ?? `bc-course-${crypto.randomUUID()}`;
      if (replaced && item) {
        queries.push(db.prepare(`SELECT id FROM courses WHERE id = ? AND user_id = ? AND ${gate} FOR UPDATE`).bind(id, userId, userId, revision));
        queries.push(db.prepare(`UPDATE courses SET name = ?,source_type = 'bcourses',source_url = ?,instructor = 'Your enrolled section',
          platform = 'bCourses calendar feed',term = 'From your bCourses feed',sync_status = 'verified' WHERE id = ? AND user_id = ? AND ${gate}`)
          .bind(item.name, item.sourceUrl, id, userId, userId, revision));
      }
      if (item && !existing) queries.push(db.prepare(`INSERT INTO courses
        (id,user_id,code,name,source_type,source_url,instructor,platform,term,accent,sync_status,last_synced_at,created_at)
        SELECT ?,?,?,?,'bcourses',?,'Your enrolled section','bCourses calendar feed','From your bCourses feed','purple','verified',?,? WHERE ${gate}`)
        .bind(id, userId, item.code, item.name, item.sourceUrl, now, now, userId, revision));
      const courseAssignments = parsed.assignments.filter(assignment => assignment.courseKey === key);
      for (const assignment of courseAssignments) queries.push(db.prepare(`INSERT INTO assignments
        (id,user_id,course_id,title,kind,due_at,status,source_url,updated_at,due_date_only,due_note)
        SELECT ?,?,?,?,?,?,COALESCE((SELECT status FROM assignments WHERE user_id = ? AND course_id = ? AND LOWER(title) = LOWER(?) AND ? ORDER BY id LIMIT 1),'open'),?,?,?,? WHERE ${gate}
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,due_at=excluded.due_at,
        source_url=excluded.source_url,updated_at=excluded.updated_at,due_date_only=excluded.due_date_only,due_note=excluded.due_note
        WHERE assignments.user_id = excluded.user_id AND assignments.course_id = excluded.course_id`)
        .bind(bcoursesAssignmentId(userId, key, assignment.uid), userId, id, assignment.title, assignment.kind, assignment.dueAt, userId, id, assignment.title, !!replaced, assignment.sourceUrl, now, assignment.dueDateOnly,
          assignment.dueDateOnly ? 'bCourses publishes this as a date-only deadline. Check the assignment for any required submission time.' : 'Deadline from your personal bCourses calendar feed. Completion marks are local to Courseflow, not submission status.', userId, revision));
      if (replaced) {
        const importedIds = courseAssignments.map(assignment => bcoursesAssignmentId(userId, key, assignment.uid));
        queries.push(db.prepare(`DELETE FROM assignments WHERE user_id = ? AND course_id = ? AND id NOT IN (${importedIds.map(() => '?').join(',')}) AND ${gate}`).bind(userId, id, ...importedIds, userId, revision));
      }
      const cancelled = parsed.cancelled.filter(event => event.courseKey === key).map(event => bcoursesAssignmentId(userId, key, event.uid));
      if (cancelled.length) queries.push(db.prepare(`DELETE FROM assignments WHERE user_id = ? AND course_id = ? AND id IN (${cancelled.map(() => '?').join(',')}) AND ${gate}`).bind(userId, id, ...cancelled, userId, revision));
      // Canvas only exports a moving window and up to 1000 events. Never infer deletions
      // from an empty/missing course, malformed items, or a potentially truncated feed.
      if (item && courseAssignments.length && !parsed.skipped && !parsed.truncated) {
        const ids = courseAssignments.map(assignment => bcoursesAssignmentId(userId, key, assignment.uid));
        const horizon = new Date(Date.now() + 365 * 86400000).toISOString();
        queries.push(db.prepare(`DELETE FROM assignments WHERE user_id = ? AND course_id = ? AND due_at >= ? AND due_at <= ? AND id NOT IN (${ids.map(() => '?').join(',')}) AND ${gate}`).bind(userId, id, now, horizon, ...ids, userId, revision));
      }
      queries.push(db.prepare(`UPDATE courses SET sync_status = ?,last_synced_at = ? WHERE id = ? AND user_id = ? AND ${gate}`)
        .bind(!item ? 'pending' : parsed.skipped || parsed.truncated ? 'partial' : 'verified', now, id, userId, userId, revision));
    }
    const results = await db.transaction(queries);
    if (!Array.isArray(results[0]) || !results[0].length) throw new BcoursesError('The connection changed during this sync. Reopen bCourses and try again.');
    return { imported: parsed.assignments.filter(assignment => selected.has(assignment.courseKey)).length, removedCourses: changeSelection ? currentImported.filter(course => !selected.has(courseKey(course)!)).length : 0, replacedCourses: replacements.size };
  }

  async function save(userId: string, keys: string[], url?: string, replaceKeys: string[] = []) {
    requireConfig();
    if (!Array.isArray(keys) || keys.length > 50 || keys.some(key => typeof key !== 'string' || !/^\d{1,20}$/.test(key)) || new Set(keys).size !== keys.length) throw new BcoursesError('Choose valid courses from the feed preview.');
    if (!Array.isArray(replaceKeys) || replaceKeys.some(key => !keys.includes(key))) throw new BcoursesError('Confirm replacements only for selected courses.');
    const row = await connection(userId);
    if (!url && !row) throw new BcoursesError('Paste your Calendar Feed link first.');
    const feedUrl = url ? validateBcoursesFeedUrl(url) : decrypt(row!, userId);
    const parsed = await readFeed(feedUrl);
    return persist(userId, row, url ? encryptFeedUrl(feedUrl, userId, secret) : row!.encryptedUrl, parsed, keys, true, replaceKeys);
  }

  async function sync(userId: string) {
    const row = await connection(userId);
    if (!row) return null;
    try {
      const parsed = await readFeed(decrypt(row, userId));
      return await persist(userId, row, row.encryptedUrl, parsed, selectedKeys(await savedCourses(userId)), false);
    } catch (error) {
      const message = error instanceof BcoursesError ? error.message : 'bCourses sync failed. Your saved assignments are still available.';
      await db.transaction([
        db.prepare('UPDATE bcourses_connections SET last_error = ? WHERE user_id = ? AND revision = ?').bind(message, userId, row.revision),
        db.prepare("UPDATE courses SET sync_status = 'needs_attention' WHERE user_id = ? AND source_type = 'bcourses' AND EXISTS (SELECT 1 FROM bcourses_connections WHERE user_id = ? AND revision = ?)").bind(userId, userId, row.revision),
      ]);
      throw new BcoursesError(message);
    }
  }

  async function disconnect(userId: string) {
    await ensure();
    await db.transaction([
      // Lock/delete the connection before courses, matching persist's lock order.
      db.prepare('DELETE FROM bcourses_connections WHERE user_id = ?').bind(userId),
      db.prepare("DELETE FROM courses WHERE user_id = ? AND source_type = 'bcourses'").bind(userId),
    ]);
  }
  return { status, preview, save, sync, disconnect };
}
