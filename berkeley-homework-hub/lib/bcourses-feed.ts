import ICAL from 'ical.js';
import { createHash } from 'node:crypto';

export class BcoursesError extends Error {}
export type FeedAssignment = { uid: string; courseKey: string; title: string; kind: string; dueAt: string; dueDateOnly: boolean; sourceUrl: string };
export type FeedCourse = { key: string; code: string; name: string; sourceUrl: string; assignmentCount: number };
export type ParsedBcoursesFeed = { courses: FeedCourse[]; assignments: FeedAssignment[]; cancelled: { uid: string; courseKey: string }[]; skipped: number; ignoredEvents: number; truncated: boolean };
export const MAX_FEED_BYTES = 4 * 1024 * 1024;
const HOST = 'bcourses.berkeley.edu';
const PACIFIC = 'America/Los_Angeles';

// Feed URLs are bearer credentials. Never include them in errors or logs.
export function validateBcoursesFeedUrl(input: string): string {
  try {
    if (typeof input !== 'string' || input.length > 512) throw new Error();
    const url = new URL(input.trim().replace(/^webcal:/i, 'https:'));
    if (url.protocol !== 'https:' || url.hostname !== HOST || url.port || url.username || url.password || url.search || url.hash
      || !/^\/feeds\/calendars\/user_[a-zA-Z0-9_-]{16,200}\.ics$/.test(url.pathname)) throw new Error();
    return url.toString();
  } catch { throw new BcoursesError('Paste your personal bCourses Calendar → Calendar Feed link, not a course page or downloaded file.'); }
}

export function bcoursesAssignmentId(userId: string, courseKey: string, uid: string) {
  return `bc-${createHash('sha256').update(JSON.stringify([userId, courseKey, uid])).digest('hex')}`;
}

export function bcoursesCourseCode(label: string, key: string) {
  const text = label.replace(/^20\d{2}\s+(?:Fall|Spring|Summer)\s+/i, '').trim();
  const match = text.match(/^([A-Za-z][A-Za-z &]*?)\s*([CR]?\d+[A-Za-z]*)\b/);
  return match ? `${match[1].trim().toUpperCase()} ${match[2].toUpperCase()}` : `BC ${key}`;
}

function zonedInstant(date: string, time: string, zone: string): string {
  const local = `${date}T${time}`;
  const wall = Date.parse(`${local}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== local) throw new Error('Invalid date');
  const formatter = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let instant = wall;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
    const rendered = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
    if (rendered === local) return new Date(instant).toISOString();
    instant += wall - Date.parse(`${rendered}Z`);
  }
  throw new Error('Nonexistent local time');
}

function parseDate(component: ICAL.Component) {
  const property = component.getFirstProperty('dtstart');
  if (!property) throw new Error('No deadline');
  const raw = String(property.toJSON()[3]);
  const dateOnly = property.type === 'date';
  if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return { dueAt: zonedInstant(raw, '23:59:00', PACIFIC), dueDateOnly: true };
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(Z)?$/);
  if (!match) throw new Error('Invalid deadline');
  const zone = match[3] ? 'UTC' : property.getParameter('tzid');
  if (typeof zone !== 'string' || !zone) throw new Error('Missing timezone');
  return { dueAt: zonedInstant(match[1], match[2], zone), dueDateOnly: false };
}

export function parseBcoursesFeed(text: string): ParsedBcoursesFeed {
  try {
    if (Buffer.byteLength(text) > MAX_FEED_BYTES || !/^BEGIN:VCALENDAR\s*$/m.test(text) || !/END:VCALENDAR\s*$/.test(text.trim())) throw new Error();
    const calendar = new ICAL.Component(ICAL.parse(text));
    if (calendar.name !== 'vcalendar' || calendar.getFirstPropertyValue('version') !== '2.0') throw new Error();
    const components = calendar.getAllSubcomponents('vevent');
    if (components.length > 1500) throw new Error();
    const courses = new Map<string, FeedCourse>();
    const assignments = new Map<string, FeedAssignment>();
    const cancelled = new Map<string, { uid: string; courseKey: string }>();
    const seen = new Set<string>();
    let skipped = 0;
    let ignoredEvents = 0;
    for (const component of components) {
      const uid = String(component.getFirstPropertyValue('uid') ?? '');
      // Canvas uses these UIDs for assignments, overrides, and discussion reply deadlines.
      if (!/^event-(?:assignment(?:-override)?|sub-assignment)-\d+$/.test(uid)) { ignoredEvents++; continue; }
      try {
        const url = new URL(String(component.getFirstPropertyValue('url') ?? ''));
        if (url.hostname !== HOST || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) throw new Error();
        const courseKey = url.pathname.match(/^\/courses\/(\d+)(?:\/|$)/)?.[1]
          ?? url.searchParams.get('include_contexts')?.match(/^course_(\d+)$/)?.[1];
        if (!courseKey) throw new Error();
        const key = `${courseKey}:${uid}`;
        // Conflicting duplicate UIDs are ambiguous. Retain saved records rather than guessing.
        if (seen.has(key)) {
          if (assignments.delete(key) && courses.has(courseKey)) courses.get(courseKey)!.assignmentCount--;
          cancelled.delete(key);
          throw new Error();
        }
        seen.add(key);
        if (String(component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED') {
          cancelled.set(key, { uid, courseKey }); continue;
        }
        if (component.hasProperty('rrule') || component.hasProperty('recurrence-id')) throw new Error();
        const summary = String(component.getFirstPropertyValue('summary') ?? '').replace(/[\u0000-\u001f]/g, ' ').trim();
        if (!summary) throw new Error();
        const label = summary.match(/\s+\[([^\]]+)\]$/)?.[1] ?? `bCourses course ${courseKey}`;
        const title = summary.replace(/\s+\[[^\]]+\]$/, '').slice(0, 250);
        const assignmentKey = url.pathname.match(/\/assignments\/(\d+)$/)?.[1] ?? url.hash.match(/^#assignment_(\d+)$/)?.[1];
        const sourceUrl = `https://${HOST}/courses/${courseKey}${assignmentKey ? `/assignments/${assignmentKey}` : ''}`;
        const date = parseDate(component);
        assignments.set(key, { uid, courseKey, title, kind: /\blab\b/i.test(title) ? 'Lab' : /quiz/i.test(title) ? 'Quiz' : /exam|midterm|final/i.test(title) ? 'Exam' : /project/i.test(title) ? 'Project' : /discussion|repl(?:y|ies)/i.test(title) ? 'Discussion' : 'Assignment', ...date, sourceUrl });
        if (!courses.has(courseKey)) courses.set(courseKey, { key: courseKey, code: bcoursesCourseCode(label, courseKey), name: label.slice(0, 200), sourceUrl: `https://${HOST}/courses/${courseKey}`, assignmentCount: 0 });
        courses.get(courseKey)!.assignmentCount++;
      } catch { skipped++; }
    }
    return { courses: [...courses.values()], assignments: [...assignments.values()], cancelled: [...cancelled.values()], skipped, ignoredEvents, truncated: components.length >= 1000 };
  } catch { throw new BcoursesError('bCourses did not return a valid calendar feed. Copy a fresh Calendar Feed link and try again.'); }
}

export async function fetchBcoursesFeed(input: string, fetcher: typeof fetch = fetch) {
  const url = validateBcoursesFeedUrl(input);
  try {
    const response = await fetcher(url, { redirect: 'manual', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000), headers: { accept: 'text/calendar' } });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_FEED_BYTES || response.headers.get('content-type')?.includes('text/html')) {
      await response.body?.cancel();
      throw new Error();
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let body = '';
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > MAX_FEED_BYTES) throw new Error();
        body += decoder.decode(chunk.value, { stream: true });
      }
    } finally { await reader.cancel(); }
    return parseBcoursesFeed(body + decoder.decode());
  } catch (error) {
    if (error instanceof BcoursesError) throw error;
    throw new BcoursesError('Could not read the bCourses feed. It may be expired or temporarily unavailable. Your saved assignments have not been changed.');
  }
}
