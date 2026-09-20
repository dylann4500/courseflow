import type { AssignmentRecord, CourseRecord, DashboardData } from './types';
import { scrapeCoursePage, SourcePendingError, type ScrapedAssignment } from './scrapers';
import { database } from './database';
import { FALL_2026_SOURCES, COURSE_CATALOG, MAX_COURSES_PER_USER, catalogBySourceType, matchCatalogSource, normalizeCourseCode, publicCatalogSourceForCode } from './course-catalog';
import { safePublicUrl } from './safe-fetch';
import { icsDateFields } from './ics-dates';
import { createBcoursesService } from './bcourses-store';
import { createSyncState } from './sync-state';
import { reconcilePublicAssignments } from './public-assignments';

let schemaReady: Promise<void> | null = null;

const FALL_2026_SNAPSHOT: Record<'cs61a' | 'math54', ScrapedAssignment[]> = {
  cs61a: [
    { title: 'Lab 0: Getting Started', kind: 'Lab', dueAt: '2026-09-01T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
    { title: 'Lab 1: Functions & Control', kind: 'Lab', dueAt: '2026-09-01T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
    { title: 'Homework 1: Functions', kind: 'Homework', dueAt: '2026-09-03T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
    { title: 'Lab 2: Higher-Order Functions', kind: 'Lab', dueAt: '2026-09-08T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
    { title: 'Homework 2: Higher-Order Functions', kind: 'Homework', dueAt: '2026-09-10T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
    { title: 'Project 1: The Game of Hog', kind: 'Project', dueAt: '2026-09-17T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.cs61a.sourceUrl },
  ],
  math54: [
    { title: 'Homework 1', kind: 'Written Problem Set', dueAt: '2026-09-08T23:59:00-07:00', sourceUrl: FALL_2026_SOURCES.math54.sourceUrl },
  ],
};

const db = database;

export function ensureSchema() {
  if (schemaReady) return schemaReady;
  const database = db();
  schemaReady = (async () => {
    await database.batch([
      database.prepare(`CREATE TABLE IF NOT EXISTS courses (
        id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, code TEXT NOT NULL,
        name TEXT NOT NULL, source_type TEXT NOT NULL, source_url TEXT NOT NULL,
        instructor TEXT DEFAULT '' NOT NULL, platform TEXT DEFAULT '' NOT NULL,
        term TEXT DEFAULT 'Fall 2026' NOT NULL, accent TEXT DEFAULT 'blue' NOT NULL,
        sync_status TEXT DEFAULT 'ready' NOT NULL, last_synced_at TEXT, created_at TEXT NOT NULL
      )`),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_courses_user_id ON courses(user_id)'),
      database.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_courses_user_code ON courses(user_id, code)'),
      database.prepare(`CREATE TABLE IF NOT EXISTS assignments (
        id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, course_id TEXT NOT NULL,
        title TEXT NOT NULL, kind TEXT NOT NULL, due_at TEXT NOT NULL,
        status TEXT DEFAULT 'open' NOT NULL, source_url TEXT, updated_at TEXT NOT NULL,
        FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
      )`),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_assignments_user_due ON assignments(user_id, due_at)'),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_assignments_course_id ON assignments(course_id)'),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_assignments_open ON assignments(user_id, status)'),
      database.prepare('ALTER TABLE assignments ADD COLUMN IF NOT EXISTS due_date_only BOOLEAN DEFAULT FALSE NOT NULL'),
      database.prepare("ALTER TABLE assignments ADD COLUMN IF NOT EXISTS due_note TEXT DEFAULT '' NOT NULL"),
      database.prepare(`CREATE TABLE IF NOT EXISTS integrations (
        id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, provider TEXT NOT NULL,
        status TEXT DEFAULT 'available' NOT NULL, created_at TEXT NOT NULL
      )`),
      database.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_integrations_user_provider ON integrations(user_id, provider)'),
      database.prepare(`CREATE TABLE IF NOT EXISTS course_requests (
        id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT DEFAULT '' NOT NULL,
        instructor TEXT DEFAULT '' NOT NULL, section TEXT DEFAULT '' NOT NULL, website TEXT,
        status TEXT DEFAULT 'searching' NOT NULL, source_url TEXT, platform TEXT, message TEXT DEFAULT '' NOT NULL,
        evidence_urls TEXT DEFAULT '[]' NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      )`),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_course_requests_user_created ON course_requests(user_id, created_at)'),
      database.prepare('CREATE INDEX IF NOT EXISTS idx_course_requests_code_status ON course_requests(code, status)'),
      database.prepare(`CREATE TABLE IF NOT EXISTS calendar_feeds (
        token TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, created_at TEXT NOT NULL,
        last_accessed_at TEXT, revoked_at TEXT
      )`),
      database.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_feeds_user ON calendar_feeds(user_id)'),
    ]);
  })();
  return schemaReady;
}

function safeId(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
}


async function reconcileCourseAssignments(userId: string, courseId: string, assignments: ScrapedAssignment[], expected?: { sourceType: string; sourceUrl: string }) {
  return reconcilePublicAssignments(db(), userId, courseId, assignments, expected);
}

async function ensureFall2026Sources(userId: string) {
  // New accounts start empty; onboarding adds only the student's chosen classes.
  const database = db();
  const now = new Date().toISOString();
  const initial = await database.prepare(`SELECT id,code,name,source_type AS sourceType,source_url AS sourceUrl,
    instructor,platform,term,accent,sync_status AS syncStatus,last_synced_at AS lastSyncedAt FROM courses WHERE user_id = ?`)
    .bind(userId).all<CourseRecord>();
  // Older builds allowed a Gradescope import to take over even when a reliable
  // public feed existed. Restore those courses before the normal sync chooses
  // which sources to fetch. Imported rows remain until a successful public
  // scrape replaces them, so a transient website failure never loses deadlines.
  const recoverable = initial.results.flatMap((course) => {
    if (course.sourceType !== 'browser_extension') return [];
    const source = publicCatalogSourceForCode(course.code, course.term);
    return source ? [{ course, source }] : [];
  });
  await database.batch(recoverable.map(({ course, source }) => database.prepare(`UPDATE courses SET
    name = ?, source_type = ?, source_url = ?, instructor = ?, platform = ?, term = ?, accent = ?,
    sync_status = 'ready', last_synced_at = NULL WHERE id = ? AND user_id = ? AND source_type = 'browser_extension'`).bind(
      source.name, source.sourceType, source.sourceUrl, source.instructor, source.platform, source.term,
      source.accent, course.id, userId,
    )));
  const saved = recoverable.length
    ? await database.prepare(`SELECT id,code,name,source_type AS sourceType,source_url AS sourceUrl,
      instructor,platform,term,accent,sync_status AS syncStatus,last_synced_at AS lastSyncedAt FROM courses WHERE user_id = ?`)
      .bind(userId).all<CourseRecord>()
    : initial;
  const changed = COURSE_CATALOG.filter((source) => saved.results.some((course) => course.sourceType === source.sourceType
    && (['name', 'sourceUrl', 'instructor', 'platform', 'term', 'accent'] as const).some((field) => course[field] !== source[field])));
  await database.batch(changed.map((source) => database.prepare(`UPDATE courses SET
    name = ?, source_type = ?, source_url = ?, instructor = ?, platform = ?, term = ?, accent = ?
    WHERE user_id = ? AND source_type = ?`).bind(
      source.name, source.sourceType, source.sourceUrl, source.instructor, source.platform, source.term,
      source.accent, userId, source.sourceType,
    )));

  const markerId = `${safeId(userId)}-fall26-official-sources-v2`;
  const marker = await database.prepare('SELECT id FROM integrations WHERE id = ? AND user_id = ?').bind(markerId, userId).first<{ id: string }>();
  if (marker) return;

  // Bootstrap only empty official sources. A first-run migration must never
  // overwrite a bCourses takeover (or a student's already-imported deadlines).
  const courses = await database.prepare(`SELECT id,source_type AS sourceType,source_url AS sourceUrl FROM courses c
    WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM assignments a WHERE a.course_id=c.id)`)
    .bind(userId).all<{ id: string; sourceType: string; sourceUrl: string }>();
  for (const key of ['cs61a', 'math54'] as const) {
    const source = FALL_2026_SOURCES[key];
    const course = courses.results.find(item => item.sourceType === source.sourceType && item.sourceUrl === source.sourceUrl);
    if (course) await reconcileCourseAssignments(userId, course.id, FALL_2026_SNAPSHOT[key], course);
  }
  await database.prepare('INSERT INTO integrations (id,user_id,provider,status,created_at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING')
    .bind(markerId, userId, 'fall26-official-sources', 'verified', now).run();
}

export async function loadDashboard(userId: string): Promise<DashboardData> {
  await ensureSchema();
  await ensureFall2026Sources(userId);
  const database = db();
  const [courseResult, assignmentResult] = await Promise.all([
    database.prepare(`SELECT id,code,name,source_type AS sourceType,source_url AS sourceUrl,instructor,platform,term,accent,
      sync_status AS syncStatus,last_synced_at AS lastSyncedAt FROM courses WHERE user_id = ? ORDER BY created_at`).bind(userId).all<CourseRecord>(),
    database.prepare(`SELECT a.id,a.course_id AS courseId,c.code AS courseCode,c.name AS courseName,a.title,a.kind,
      a.due_at AS dueAt,a.due_date_only AS dueDateOnly,a.due_note AS dueNote,a.status,a.source_url AS sourceUrl,c.accent FROM assignments a
      JOIN courses c ON c.id = a.course_id WHERE a.user_id = ? ORDER BY a.due_at`).bind(userId).all<AssignmentRecord>(),
  ]);
  const courses = courseResult.results;
  const assignments = assignmentResult.results.filter((assignment) => Number.isFinite(new Date(assignment.dueAt).getTime()))
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  const invalidAssignmentIds = assignmentResult.results.filter((assignment) => !Number.isFinite(new Date(assignment.dueAt).getTime())).map((assignment) => assignment.id);
  if (invalidAssignmentIds.length) {
    await database.batch(invalidAssignmentIds.map((id) => database.prepare('DELETE FROM assignments WHERE id = ? AND user_id = ?').bind(id, userId)));
  }
  const lastSyncedAt = courses.map((course) => course.lastSyncedAt).filter(Boolean).sort().at(-1) ?? null;
  const data = { courses, assignments, updates: 0, lastSyncedAt };
  const syncState = createSyncState(database);
  await syncState.initialize(userId, data);
  const sync = await syncState.view(userId);
  return { ...data, ...sync, syncInfo: { ...sync.syncInfo, backgroundConfigured: (process.env.CRON_SECRET?.length ?? 0) >= 32 && process.env.VERCEL_ENV === 'production' } };
}

export function previewDashboard(): DashboardData {
  const now = new Date().toISOString();
  const courses: CourseRecord[] = (['cs61a', 'math54'] as const).map((id) => ({
    ...FALL_2026_SOURCES[id],
    id: `preview-${id}`, syncStatus: 'verified', lastSyncedAt: now,
  }));
  const assignment = (id: string, courseId: string, item: ScrapedAssignment): AssignmentRecord => {
    const course = courses.find((candidate) => candidate.id === courseId)!;
    return { id, courseId, courseCode: course.code, courseName: course.name, ...item, status: 'open', accent: course.accent };
  };
  return {
    courses,
    assignments: [
      ...FALL_2026_SNAPSHOT.cs61a.map((item) => assignment(`preview-cs-${safeId(item.title)}`, 'preview-cs61a', item)),
      ...FALL_2026_SNAPSHOT.math54.map((item) => assignment(`preview-math-${safeId(item.title)}`, 'preview-math54', item)),
    ].sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    updates: 0,
    lastSyncedAt: now,
  };
}

export async function addCourse(userId: string, input: { catalogId?: string; code?: string; name?: string; sourceUrl?: string }) {
  await ensureSchema();
  const preset = input.catalogId ? COURSE_CATALOG.find((course) => course.id === input.catalogId) : null;
  if (input.catalogId && !preset) throw new Error('Choose a class from the current catalog.');
  if (preset?.availability === 'unconfirmed') throw new Error('This Fall 2026 offering has not been verified.');
  if (!preset && (!input.code || !input.name || !input.sourceUrl)) throw new Error('Add a course code, name, and source page.');
  const url = new URL(preset?.sourceUrl ?? input.sourceUrl!);
  if (url.hostname === 'bcourses.berkeley.edu' && url.pathname.startsWith('/feeds/')) throw new Error('Use Import from bCourses to securely connect a private feed. Do not add it as a public source.');
  if (url.protocol !== 'https:') throw new Error('Course pages must use HTTPS.');
  const rawCode = (preset?.code ?? input.code!).trim().toUpperCase().slice(0, 24);
  const matched = preset ?? matchCatalogSource(rawCode, url.toString());
  if (matched?.availability === 'unconfirmed') throw new Error('This Fall 2026 offering has not been verified.');
  const code = matched?.code ?? rawCode;
  const existing = await db().prepare('SELECT code FROM courses WHERE user_id = ?').bind(userId).all<{ code: string }>();
  if (existing.results.some((course) => normalizeCourseCode(course.code) === normalizeCourseCode(code))) {
    throw new Error('That class is already connected. Remove it first to choose a different lecture section.');
  }
  if (existing.results.length >= MAX_COURSES_PER_USER) throw new Error(`You can connect up to ${MAX_COURSES_PER_USER} classes. Remove one to add another.`);
  // The server fetches custom pages on every sync; never let them point at private networks.
  if (!matched) await safePublicUrl(url.toString());
  const sourceType = matched?.sourceType ?? 'custom';
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db().prepare(`INSERT INTO courses
    (id,user_id,code,name,source_type,source_url,instructor,platform,term,accent,sync_status,last_synced_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      id, userId, code, (matched?.name ?? input.name!).trim().slice(0, 100), sourceType, url.toString(),
      matched?.instructor ?? 'Not listed', matched?.platform ?? 'Course website',
      'Fall 2026', matched?.accent ?? (code.includes('MATH') ? 'gold' : 'blue'), matched?.availability === 'reference' ? 'reference' : matched?.availability === 'pending' ? 'pending' : 'ready', null, now,
    ).run();
  return loadDashboard(userId);
}

export async function acceptDiscoveredCourse(userId: string, input: { code: string; name?: string; instructor?: string }, source: {
  sourceUrl: string; platform?: string; assignments: ScrapedAssignment[];
}) {
  const added = await addCourse(userId, { code: input.code, name: input.name?.trim() || input.code, sourceUrl: source.sourceUrl });
  const course = added.courses.find(item => normalizeCourseCode(item.code) === normalizeCourseCode(input.code));
  if (!course) throw new Error('The discovered class could not be saved.');
  const now = new Date().toISOString();
  await db().prepare(`UPDATE courses SET instructor = ?, platform = ?, sync_status = 'verified', last_synced_at = ?
    WHERE id = ? AND user_id = ?`).bind(input.instructor?.trim() || 'Not listed', source.platform || 'Public course website', now, course.id, userId).run();
  await reconcileCourseAssignments(userId, course.id, source.assignments, { sourceType: course.sourceType, sourceUrl: source.sourceUrl });
  return loadDashboard(userId);
}

export async function removeCourse(userId: string, courseId: string) {
  await ensureSchema();
  const database = db();
  const course = await database.prepare('SELECT id FROM courses WHERE id = ? AND user_id = ?').bind(courseId, userId).first<{ id: string }>();
  if (!course) throw new Error('Class not found.');
  await database.batch([
    database.prepare('DELETE FROM assignments WHERE course_id = ? AND user_id = ?').bind(courseId, userId),
    database.prepare('DELETE FROM courses WHERE id = ? AND user_id = ?').bind(courseId, userId),
  ]);
  return loadDashboard(userId);
}

export async function getOrCreateCalendarFeed(userId: string, origin: string) {
  await ensureSchema();
  const database = db();
  let feed = await database.prepare('SELECT token FROM calendar_feeds WHERE user_id = ? AND revoked_at IS NULL').bind(userId).first<{ token: string }>();
  if (!feed) {
    feed = { token: crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '') };
    await database.prepare('INSERT INTO calendar_feeds (token,user_id,created_at) VALUES (?,?,?)').bind(feed.token, userId, new Date().toISOString()).run();
  }
  const feedUrl = `${origin.replace(/\/$/, '')}/api/calendar/feed/${feed.token}`;
  return { feedUrl, googleCalendarUrl: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feedUrl)}` };
}

export async function calendarFeedByToken(token: string) {
  await ensureSchema();
  const database = db();
  const feed = await database.prepare('SELECT user_id AS userId FROM calendar_feeds WHERE token = ? AND revoked_at IS NULL').bind(token).first<{ userId: string }>();
  if (!feed) return null;
  await database.prepare('UPDATE calendar_feeds SET last_accessed_at = ? WHERE token = ?').bind(new Date().toISOString(), token).run();
  // Serve saved deadlines. An unauthenticated poll must not trigger a full source
  // scrape; the scheduled background sync and in-app syncs keep this data fresh.
  return loadDashboard(feed.userId);
}

export async function updateAssignmentStatus(userId: string, id: string, status: string) {
  await ensureSchema();
  if (!['open', 'complete'].includes(status)) throw new Error('Invalid assignment status.');
  await db().prepare('UPDATE assignments SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(status, new Date().toISOString(), id, userId).run();
  return loadDashboard(userId);
}

export async function syncUserCourses(userId: string, sourceCache = new Map<string, Promise<ScrapedAssignment[]>>()): Promise<DashboardData> {
  await ensureSchema();
  await ensureFall2026Sources(userId);
  const database = db();
  // Fetch the personal feed once, not once per imported course. Its failure must
  // not block public sources or erase the student's last successful import.
  try { await createBcoursesService(database, process.env.GOOGLE_TOKEN_ENCRYPTION_KEY ?? '').sync(userId); }
  catch { /* The private integration records a safe, user-visible error. */ }
  const courseRows = await database.prepare('SELECT id,source_type AS sourceType,source_url AS sourceUrl FROM courses WHERE user_id = ?').bind(userId).all<{ id: string; sourceType: string; sourceUrl: string }>();
  const check = async (course: { id: string; sourceType: string; sourceUrl: string }) => {
    // Private sources are refreshed by their own trusted client/feed. The server
    // cannot and must not attempt to impersonate a student on Gradescope.
    if (course.sourceType === 'bcourses' || course.sourceType === 'browser_extension') return;
    const source = catalogBySourceType(course.sourceType);
    if (source?.availability === 'reference' || source?.availability === 'unconfirmed') {
      await database.prepare("UPDATE courses SET sync_status = 'reference' WHERE id = ? AND user_id = ? AND source_type = ? AND source_url = ?").bind(course.id, userId, course.sourceType, course.sourceUrl).run();
      return;
    }
    try {
      const key = JSON.stringify([course.sourceType, course.sourceUrl]);
      if (!sourceCache.has(key)) sourceCache.set(key, scrapeCoursePage(course.sourceType, course.sourceUrl));
      const scraped = await sourceCache.get(key)!;
      if (!scraped.length) throw new SourcePendingError('No published assignment deadlines found');
      await reconcileCourseAssignments(userId, course.id, scraped, course);
      await database.prepare('UPDATE courses SET sync_status = ?, last_synced_at = ? WHERE id = ? AND user_id = ? AND source_type = ? AND source_url = ?').bind(source?.availability === 'partial' ? 'partial' : 'verified', new Date().toISOString(), course.id, userId, course.sourceType, course.sourceUrl).run();
    } catch (error) {
      await database.prepare('UPDATE courses SET sync_status = ? WHERE id = ? AND user_id = ? AND source_type = ? AND source_url = ?').bind(error instanceof SourcePendingError ? 'pending' : 'needs_attention', course.id, userId, course.sourceType, course.sourceUrl).run();
    }
  };
  for (let index = 0; index < courseRows.results.length; index += 3) await Promise.all(courseRows.results.slice(index, index + 3).map(check));
  return loadDashboard(userId);
}

export function dashboardToIcs(data: DashboardData) {
  const escape = (value: string) => value.replace(/[\\;,]/g, (match) => `\\${match}`).replace(/\n/g, '\\n');
  const format = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const events = data.assignments.filter((item) => item.status !== 'complete' && Number.isFinite(new Date(item.dueAt).getTime())).map((item) => [
    'BEGIN:VEVENT', `UID:${item.id}@courseflow`, `DTSTAMP:${format(new Date().toISOString())}`,
    ...icsDateFields(item),
    ...(item.dueNote ? [`DESCRIPTION:${escape(item.dueNote)}`] : []),
    `SUMMARY:${escape(`${item.courseCode} · ${item.title}`)}`, `URL:${item.sourceUrl ?? ''}`, 'END:VEVENT',
  ].join('\r\n')).join('\r\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Courseflow//Berkeley Assignments//EN', 'CALSCALE:GREGORIAN', events, 'END:VCALENDAR'].join('\r\n');
}
