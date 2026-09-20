import { createHash, randomBytes } from 'node:crypto';
import type { database } from './database';
import { MAX_COURSES_PER_USER, normalizeCourseCode, publicCatalogSourceForCode } from './course-catalog.ts';

type DB = ReturnType<typeof database>;
export class ExtensionImportError extends Error {}

export type ExtensionImport = {
  provider: 'gradescope';
  course: {
    externalId: string;
    code: string;
    name: string;
    term: 'Fall 2026';
    sourceUrl: string;
  };
  assignments: {
    externalId: string;
    title: string;
    kind: string;
    dueAt: string;
    sourceUrl: string;
  }[];
};

type SavedCourse = { id: string; code: string; sourceType: string; name: string };
type TokenRow = { id: string; label: string; createdAt: string; lastUsedAt: string | null };
const schemas = new WeakMap<DB, Promise<void>>();
const providerHosts = { gradescope: new Set(['www.gradescope.com', 'gradescope.com']) } as const;

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function safeUrl(value: unknown, provider: ExtensionImport['provider']) {
  try {
    if (typeof value !== 'string' || value.length > 500) throw new Error();
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !providerHosts[provider].has(url.hostname)) throw new Error();
    url.hash = '';
    return url.toString();
  } catch { throw new ExtensionImportError('The extension sent an invalid Gradescope link.'); }
}

function shortText(value: unknown, label: string, max: number) {
  if (typeof value !== 'string') throw new ExtensionImportError(`${label} is missing.`);
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.length > max) throw new ExtensionImportError(`${label} is invalid.`);
  return text;
}

export function validateExtensionImport(value: unknown): ExtensionImport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ExtensionImportError('The extension sent invalid import data.');
  const raw = value as Record<string, unknown>;
  if (raw.provider !== 'gradescope' || !raw.course || typeof raw.course !== 'object' || Array.isArray(raw.course) || !Array.isArray(raw.assignments)) {
    throw new ExtensionImportError('This Courseflow build supports Gradescope course imports only.');
  }
  if (!raw.assignments.length) throw new ExtensionImportError('No dated assignments were found. Open the Gradescope course assignments page and try again.');
  if (raw.assignments.length > 500) throw new ExtensionImportError('This course contains too many assignments for one import.');
  const input = raw.course as Record<string, unknown>;
  const externalId = shortText(input.externalId, 'Gradescope course ID', 80);
  if (!/^\d{1,20}$/.test(externalId)) throw new ExtensionImportError('The Gradescope course ID is invalid.');
  const code = shortText(input.code, 'Course code', 24).toUpperCase();
  if (!normalizeCourseCode(code) || !/^[A-Z][A-Z0-9 &.-]*$/.test(code)) throw new ExtensionImportError('Enter a valid Berkeley course code, such as CS 70.');
  const name = shortText(input.name, 'Course name', 160);
  if (input.term !== 'Fall 2026') throw new ExtensionImportError('Only Fall 2026 imports are enabled in this Courseflow deployment.');
  const sourceUrl = safeUrl(input.sourceUrl, 'gradescope');
  const seen = new Set<string>();
  const assignments = raw.assignments.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ExtensionImportError(`Assignment ${index + 1} is invalid.`);
    const row = item as Record<string, unknown>;
    const assignmentId = shortText(row.externalId, `Assignment ${index + 1} ID`, 100);
    if (!/^[A-Za-z0-9:_-]{1,100}$/.test(assignmentId) || seen.has(assignmentId)) throw new ExtensionImportError('Gradescope returned duplicate or invalid assignment IDs.');
    seen.add(assignmentId);
    const dueAt = shortText(row.dueAt, `Assignment ${index + 1} deadline`, 40);
    const time = new Date(dueAt).getTime();
    if (!Number.isFinite(time) || time < Date.parse('2026-07-01T00:00:00Z') || time >= Date.parse('2027-02-01T00:00:00Z')) {
      throw new ExtensionImportError('A deadline falls outside the supported Fall 2026 date range. Review the preview before importing.');
    }
    return {
      externalId: assignmentId,
      title: shortText(row.title, `Assignment ${index + 1} title`, 250),
      kind: shortText(row.kind, `Assignment ${index + 1} type`, 40),
      dueAt: new Date(time).toISOString(),
      sourceUrl: safeUrl(row.sourceUrl, 'gradescope'),
    };
  });
  return { provider: 'gradescope', course: { externalId, code, name, term: 'Fall 2026', sourceUrl }, assignments };
}

export function createExtensionService(db: DB) {
  async function ensure() {
    if (!schemas.has(db)) schemas.set(db, db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS extension_tokens (
        id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,label TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_used_at TIMESTAMPTZ,revoked_at TIMESTAMPTZ
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_extension_tokens_user ON extension_tokens(user_id,revoked_at)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS extension_courses (
        user_id TEXT NOT NULL,provider TEXT NOT NULL,external_course_id TEXT NOT NULL,course_id TEXT NOT NULL,
        last_imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(user_id,provider,external_course_id)
      )`),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_extension_courses_course ON extension_courses(user_id,course_id)'),
      db.prepare(`CREATE TABLE IF NOT EXISTS extension_assignments (
        user_id TEXT NOT NULL,provider TEXT NOT NULL,external_course_id TEXT NOT NULL,external_assignment_id TEXT NOT NULL,
        assignment_id TEXT UNIQUE NOT NULL,last_seen_revision TEXT NOT NULL,
        PRIMARY KEY(user_id,provider,external_course_id,external_assignment_id)
      )`),
    ]).then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }

  async function status(userId: string) {
    await ensure();
    const tokens = await db.prepare(`SELECT id,label,created_at AS createdAt,last_used_at AS lastUsedAt FROM extension_tokens
      WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC`).bind(userId).all<TokenRow>();
    const imports = await db.prepare(`SELECT ec.provider,c.code,c.name,ec.last_imported_at AS lastImportedAt
      FROM extension_courses ec JOIN courses c ON c.id=ec.course_id AND c.user_id=ec.user_id
      WHERE ec.user_id=? AND c.source_type='browser_extension' ORDER BY ec.last_imported_at DESC`).bind(userId).all<{ provider: string; code: string; name: string; lastImportedAt: string }>();
    return { tokens: tokens.results, imports: imports.results };
  }

  async function createToken(userId: string, label = 'Chrome on this device') {
    await ensure();
    const savedLabel = shortText(label, 'Device name', 60);
    const id = crypto.randomUUID();
    const token = `cfext_${randomBytes(32).toString('base64url')}`;
    await db.prepare('INSERT INTO extension_tokens (id,user_id,token_hash,label) VALUES (?,?,?,?)')
      .bind(id, userId, digest(token), savedLabel).run();
    return { id, token, label: savedLabel };
  }

  async function revoke(userId: string, id: string) {
    await ensure();
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new ExtensionImportError('Choose a valid extension connection.');
    await db.prepare('UPDATE extension_tokens SET revoked_at=NOW() WHERE id=? AND user_id=? AND revoked_at IS NULL').bind(id, userId).run();
  }

  async function authenticate(token: string | null) {
    await ensure();
    if (!token || !/^cfext_[A-Za-z0-9_-]{40,60}$/.test(token)) throw new ExtensionImportError('Connect the extension to Courseflow again.');
    const row = await db.prepare('SELECT id,user_id AS userId FROM extension_tokens WHERE token_hash=? AND revoked_at IS NULL')
      .bind(digest(token)).first<{ id: string; userId: string }>();
    if (!row) throw new ExtensionImportError('This extension connection is invalid or has been revoked.');
    await db.prepare('UPDATE extension_tokens SET last_used_at=NOW() WHERE id=? AND revoked_at IS NULL').bind(row.id).run();
    return row.userId;
  }

  async function importCourse(userId: string, raw: unknown) {
    await ensure();
    const input = validateExtensionImport(raw);
    const publicSource = publicCatalogSourceForCode(input.course.code, input.course.term);
    if (publicSource) {
      throw new ExtensionImportError(`${publicSource.code} already has an automatic public course-site sync. Use Sync all classes now; a Gradescope import would disable that feed.`);
    }
    const mapping = await db.prepare(`SELECT course_id AS courseId FROM extension_courses
      WHERE user_id=? AND provider=? AND external_course_id=?`).bind(userId, input.provider, input.course.externalId).first<{ courseId: string }>();
    const saved = await db.prepare('SELECT id,code,source_type AS sourceType,name FROM courses WHERE user_id=?').bind(userId).all<SavedCourse>();
    let course = mapping ? saved.results.find(item => item.id === mapping.courseId) : undefined;
    course ??= saved.results.find(item => normalizeCourseCode(item.code) === normalizeCourseCode(input.course.code));
    if (course?.sourceType === 'bcourses') throw new ExtensionImportError(`${course.code} currently uses bCourses. Disconnect that course from bCourses before replacing it with Gradescope.`);
    if (!course && saved.results.length >= MAX_COURSES_PER_USER) throw new ExtensionImportError(`You can connect up to ${MAX_COURSES_PER_USER} classes. Remove one in Courseflow before importing another.`);
    const courseId = course?.id ?? `ext-course-${crypto.randomUUID()}`;
    const revision = crypto.randomUUID();
    const now = new Date().toISOString();
    const firstTakeover = !!course && course.sourceType !== 'browser_extension';
    const ids = input.assignments.map(item => `ext-${digest(JSON.stringify([userId, input.provider, input.course.externalId, item.externalId]))}`);
    const queries = [db.prepare('SELECT id FROM courses WHERE id=? AND user_id=? FOR UPDATE').bind(courseId, userId)];
    if (!course) queries.push(db.prepare(`INSERT INTO courses
      (id,user_id,code,name,source_type,source_url,instructor,platform,term,accent,sync_status,last_synced_at,created_at)
      VALUES (?,?,?,?,'browser_extension',?,'Your enrolled section','Gradescope via Courseflow extension','Fall 2026','purple','verified',?,?)`)
      .bind(courseId, userId, input.course.code, input.course.name, input.course.sourceUrl, now, now));
    else queries.push(db.prepare(`UPDATE courses SET code=?,name=?,source_type='browser_extension',source_url=?,platform='Gradescope via Courseflow extension',
      term='Fall 2026',sync_status='verified',last_synced_at=? WHERE id=? AND user_id=?`)
      .bind(input.course.code, course.name, input.course.sourceUrl, now, courseId, userId));
    if (firstTakeover) queries.push(db.prepare('DELETE FROM assignments WHERE user_id=? AND course_id=?').bind(userId, courseId));
    queries.push(db.prepare(`INSERT INTO extension_courses (user_id,provider,external_course_id,course_id,last_imported_at) VALUES (?,?,?,?,NOW())
      ON CONFLICT(user_id,provider,external_course_id) DO UPDATE SET course_id=excluded.course_id,last_imported_at=NOW()`)
      .bind(userId, input.provider, input.course.externalId, courseId));
    input.assignments.forEach((item, index) => {
      const id = ids[index];
      queries.push(db.prepare(`INSERT INTO assignments
        (id,user_id,course_id,title,kind,due_at,status,source_url,updated_at,due_date_only,due_note)
        VALUES (?,?,?,?,?,?,'open',?,?,FALSE,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,
        due_at=excluded.due_at,source_url=excluded.source_url,updated_at=excluded.updated_at,due_date_only=FALSE,due_note=excluded.due_note
        WHERE assignments.user_id=excluded.user_id AND assignments.course_id=excluded.course_id`)
        .bind(id, userId, courseId, item.title, item.kind, item.dueAt, item.sourceUrl, now,
          'Imported from your signed-in Gradescope course page by the Courseflow extension. Confirm personal extensions and late deadlines in Gradescope.'));
      queries.push(db.prepare(`INSERT INTO extension_assignments
        (user_id,provider,external_course_id,external_assignment_id,assignment_id,last_seen_revision) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id,provider,external_course_id,external_assignment_id) DO UPDATE SET assignment_id=excluded.assignment_id,last_seen_revision=excluded.last_seen_revision`)
        .bind(userId, input.provider, input.course.externalId, item.externalId, id, revision));
    });
    queries.push(db.prepare(`DELETE FROM assignments WHERE user_id=? AND id IN (
      SELECT assignment_id FROM extension_assignments WHERE user_id=? AND provider=? AND external_course_id=? AND last_seen_revision<>?
    )`).bind(userId, userId, input.provider, input.course.externalId, revision));
    queries.push(db.prepare('DELETE FROM extension_assignments WHERE user_id=? AND provider=? AND external_course_id=? AND last_seen_revision<>?')
      .bind(userId, input.provider, input.course.externalId, revision));
    await db.transaction(queries);
    return { imported: input.assignments.length, courseId, courseCode: input.course.code };
  }

  return { status, createToken, revoke, authenticate, importCourse };
}
