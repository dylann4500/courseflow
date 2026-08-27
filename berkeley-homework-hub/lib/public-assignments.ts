import type { database } from './database';
import type { ScrapedAssignment } from './scrapers';
import { createHash } from 'node:crypto';

export async function reconcilePublicAssignments(db: ReturnType<typeof database>, userId: string, courseId: string, assignments: ScrapedAssignment[], expected?: { sourceType: string; sourceUrl: string }) {
  const current = await db.prepare('SELECT id,title FROM assignments WHERE user_id = ? AND course_id = ?').bind(userId, courseId).all<{ id: string; title: string }>();
  const existingIds = new Map(current.results.map(item => [item.title.toLowerCase(), item.id]));
  const valid = [...new Map(assignments.filter(item => Number.isFinite(new Date(item.dueAt).getTime())).map(item => [item.title.toLowerCase(), item])).values()];
  if (!valid.length) throw new Error('Source returned no valid assignment dates');
  const items = valid.map(item => ({ ...item, id: existingIds.get(item.title.toLowerCase()) ?? `${courseId}-${createHash('sha256').update(item.title.toLowerCase()).digest('hex').slice(0, 32)}` }));
  const now = new Date().toISOString();
  const gate = `EXISTS (SELECT 1 FROM courses WHERE id = ? AND user_id = ?${expected ? ' AND source_type = ? AND source_url = ?' : ''})`;
  const guard = [courseId, userId, ...(expected ? [expected.sourceType, expected.sourceUrl] : [])];
  await db.transaction([
    db.prepare('SELECT id FROM courses WHERE id = ? AND user_id = ? FOR UPDATE').bind(courseId, userId),
    ...items.map(item => db.prepare(`INSERT INTO assignments
      (id,user_id,course_id,title,kind,due_at,status,source_url,updated_at,due_date_only,due_note)
      SELECT ?,?,?,?,?,?,'open',?,?,?,? WHERE ${gate}
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,due_at=excluded.due_at,source_url=excluded.source_url,
      updated_at=excluded.updated_at,due_date_only=excluded.due_date_only,due_note=excluded.due_note
      WHERE assignments.user_id=excluded.user_id AND assignments.course_id=excluded.course_id`)
      .bind(item.id, userId, courseId, item.title, item.kind, item.dueAt, item.sourceUrl, now, item.dueDateOnly ?? false, item.dueNote ?? '', ...guard)),
    // The course lock + expected source guard prevents a stale scraper from
    // restoring rows after a bCourses takeover. Completion status isn't overwritten.
    db.prepare(`DELETE FROM assignments WHERE user_id = ? AND course_id = ? AND id NOT IN (${items.map(() => '?').join(',')}) AND ${gate}`)
      .bind(userId, courseId, ...items.map(item => item.id), ...guard),
  ]);
}
