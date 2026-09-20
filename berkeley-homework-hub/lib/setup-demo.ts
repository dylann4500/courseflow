import { COURSE_CATALOG, normalizeCourseCode } from './course-catalog.ts';
import { normalizePhoneNumber } from './phone-number.ts';
import type { BcoursesState } from './bcourses-store';
import type { AssignmentRecord, CourseRecord, CourseRequestResult, DashboardData } from './types';

// In-browser stand-in for Courseflow's API, used only by the signed-out /?demo=setup
// preview. The real setup screens run against it: nothing reaches the server, no
// text message is sent, and no call is scheduled.

type Seed = { name: string; email: string };
type Reply = { status?: number; body: unknown };
type Body = Record<string, unknown>;

const DEMO_FEED: BcoursesState['courses'] = [
  { key: '1541001', code: 'SOCIOL 1', name: '2026 Fall SOCIOL 1 001 LEC 001 Introduction to Sociology', sourceUrl: 'https://bcourses.berkeley.edu/courses/1541001', assignmentCount: 11, selected: false },
  { key: '1541002', code: 'ENGLISH R1A', name: '2026 Fall ENGLISH R1A 006 SEM 006 Reading and Composition', sourceUrl: 'https://bcourses.berkeley.edu/courses/1541002', assignmentCount: 8, selected: false },
  { key: '1541003', code: 'MCELLBI 32', name: '2026 Fall MCELLBI 32 001 LEC 001 Introduction to Human Physiology', sourceUrl: 'https://bcourses.berkeley.edu/courses/1541003', assignmentCount: 6, selected: false },
];
const failure = (message: string, status = 400): Reply => ({ status, body: { error: message } });

export function createSetupDemo(seed: Seed, passthrough: typeof fetch, origin: string, delayMs = 350) {
  let data: DashboardData = { courses: [], assignments: [], updates: 0, lastSyncedAt: null };
  let bcourses: BcoursesState = { configured: true, connected: false, lastSyncedAt: null, lastError: null, courses: [], skipped: 0, ignoredEvents: 0, truncated: false };
  const profile = { name: seed.name, dailyReminderEnabled: true, voiceReminderEnabled: false, phoneNumber: '', voiceReminderTime: '20:30', phoneVerified: false };
  let pending: { phoneNumber: string; reminderTime: string } | null = null;
  const settings = () => ({ ...profile });

  const sampleWork = (course: CourseRecord, count: number): AssignmentRecord[] => Array.from({ length: count }, (_, index) => ({
    id: `${course.id}-${index}`, courseId: course.id, courseCode: course.code, courseName: course.name, title: `Assignment ${index + 1}`,
    kind: 'Assignment', dueAt: new Date(Date.now() + (index * 3 + 2) * 86_400_000).toISOString(), dueDateOnly: false, dueNote: '',
    status: 'open', sourceUrl: null, accent: course.accent,
  }));
  const addCourse = (course: CourseRecord, work: number) => {
    data = { ...data, courses: [...data.courses, course], assignments: [...data.assignments, ...sampleWork(course, work)], lastSyncedAt: new Date().toISOString() };
  };
  const removeCourses = (keep: (course: CourseRecord) => boolean) => {
    const kept = new Set(data.courses.filter(keep).map(course => course.id));
    data = { ...data, courses: data.courses.filter(course => kept.has(course.id)), assignments: data.assignments.filter(item => kept.has(item.courseId)) };
  };
  const bcoursesReply = (imported: number, removedCourses = 0): Reply => ({ body: { data, state: bcourses, googleSync: 'not_connected', result: { imported, removedCourses, replacedCourses: 0 } } });

  const routes: Record<string, (body: Body) => Reply> = {
    'POST /api/onboarding': body => ({ body: { name: profile.name, step: body.step, completedAt: body.complete ? new Date().toISOString() : null } }),
    'POST /api/courses': body => {
      const preset = COURSE_CATALOG.find(course => course.id === body.catalogId);
      if (!preset) return failure('Choose a class from the current catalog.');
      if (preset.availability === 'unconfirmed') return failure('This Fall 2026 offering has not been verified.');
      if (data.courses.some(course => normalizeCourseCode(course.code) === normalizeCourseCode(preset.code))) {
        return failure('That class is already connected. Remove it first to choose a different lecture section.');
      }
      const status = preset.availability === 'public' ? 'verified' : preset.availability;
      addCourse({ id: `demo-${preset.id}`, code: preset.code, name: preset.name, sourceType: preset.sourceType, sourceUrl: preset.sourceUrl,
        instructor: preset.instructor, platform: preset.platform, term: preset.term, accent: preset.accent, syncStatus: status,
        lastSyncedAt: new Date().toISOString() }, preset.availability === 'public' ? 3 : preset.availability === 'partial' ? 2 : 0);
      return { body: data };
    },
    'DELETE /api/courses': body => { removeCourses(course => course.id !== body.id); return { body: data }; },
    'POST /api/sync': () => ({ body: { ...data, googleSync: 'not_connected' } }),
    'POST /api/course-requests': body => ({ body: { status: 'not_found', evidenceUrls: [],
      message: `Demo: your real account would now search public Fall 2026 course sites for ${String(body.code || 'this class').toUpperCase()} and add it if it finds dated homework.` } satisfies CourseRequestResult }),
    'GET /api/integrations/bcourses': () => ({ body: bcourses }),
    'POST /api/integrations/bcourses': body => {
      if (body.action === 'preview') {
        if (!body.feedUrl && !bcourses.connected) return failure('Paste your bCourses Calendar Feed link first.');
        const selected = new Set(bcourses.courses.filter(course => course.selected).map(course => course.key));
        return { body: { courses: DEMO_FEED.map(course => ({ ...course, selected: selected.has(course.key) })), skipped: 0, ignoredEvents: 4, truncated: false } };
      }
      if (body.action === 'save') {
        const keys = new Set(Array.isArray(body.courseKeys) ? body.courseKeys.map(String) : []);
        const before = data.courses.length;
        removeCourses(course => course.sourceType !== 'bcourses' || keys.has(course.id.replace('demo-bc-', '')));
        const removed = before - data.courses.length;
        for (const course of DEMO_FEED) {
          if (!keys.has(course.key) || data.courses.some(item => item.id === `demo-bc-${course.key}`)) continue;
          addCourse({ id: `demo-bc-${course.key}`, code: course.code, name: course.name, sourceType: 'bcourses', sourceUrl: course.sourceUrl,
            instructor: 'Your enrolled section', platform: 'bCourses calendar feed', term: 'From your bCourses feed', accent: 'purple',
            syncStatus: 'verified', lastSyncedAt: new Date().toISOString() }, course.assignmentCount);
        }
        bcourses = { ...bcourses, connected: true, lastSyncedAt: new Date().toISOString(), ignoredEvents: 4, courses: DEMO_FEED.map(course => ({ ...course, selected: keys.has(course.key) })) };
        return bcoursesReply(DEMO_FEED.filter(course => keys.has(course.key)).reduce((sum, course) => sum + course.assignmentCount, 0), removed);
      }
      return bcoursesReply(data.assignments.filter(item => item.courseId.startsWith('demo-bc-')).length);
    },
    'DELETE /api/integrations/bcourses': () => {
      removeCourses(course => course.sourceType !== 'bcourses');
      bcourses = { ...bcourses, connected: false, lastSyncedAt: null, courses: [] };
      return bcoursesReply(0);
    },
    'POST /api/integrations/google/sync': () => ({ body: { configured: true, connected: true, googleEmail: seed.email, lastSyncedAt: new Date().toISOString() } }),
    'POST /api/settings': body => {
      if (typeof body.dailyReminderEnabled === 'boolean') profile.dailyReminderEnabled = body.dailyReminderEnabled;
      const voice = body.voiceReminder as { enabled?: unknown; reminderTime?: unknown } | undefined;
      if (voice) {
        if (voice.enabled && !profile.phoneVerified) return failure('Verify this phone number before turning on nightly calls.');
        profile.voiceReminderEnabled = voice.enabled === true;
        if (typeof voice.reminderTime === 'string') profile.voiceReminderTime = voice.reminderTime;
      }
      return { body: settings() };
    },
    'POST /api/settings/phone-verification/start': body => {
      try {
        pending = { phoneNumber: normalizePhoneNumber(body.phoneNumber), reminderTime: String(body.reminderTime ?? '20:30') };
      } catch (error) { return failure(error instanceof Error ? error.message : 'Enter a valid phone number.'); }
      return { body: { ...pending, verified: false, message: 'Demo: no text was sent. Enter any 6-digit code, like 123456.' } };
    },
    'POST /api/settings/phone-verification/confirm': body => {
      if (!pending || pending.phoneNumber !== String(body.phoneNumber ?? '').replace(/[\s().-]/g, '')) return failure('Request a new verification code for this number.');
      if (!/^\d{4,8}$/.test(String(body.code ?? ''))) return failure('Enter the verification code from the text message.');
      Object.assign(profile, { phoneNumber: pending.phoneNumber, voiceReminderTime: pending.reminderTime, phoneVerified: true, voiceReminderEnabled: true });
      return { body: { phoneNumber: profile.phoneNumber, reminderTime: profile.voiceReminderTime, verified: true, enabled: true,
        message: 'Demo: verified. In your real account, nightly calls would now be on.' } };
    },
  };

  return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), origin);
    const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const route = url.origin === new URL(origin).origin ? routes[`${method} ${url.pathname}`] : undefined;
    if (!route) return passthrough(input, init);
    const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) as Body : {};
    await new Promise(resolve => setTimeout(resolve, delayMs));
    const reply = route(body);
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
}

// Routes the page's API calls to the demo until the returned cleanup runs.
export function installSetupDemo(seed: Seed) {
  const original = window.fetch;
  window.fetch = createSetupDemo(seed, original.bind(window), window.location.origin);
  return () => { window.fetch = original; };
}
