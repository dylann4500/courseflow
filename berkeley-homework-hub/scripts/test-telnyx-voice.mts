import { createTelnyxVoiceProvider } from '../lib/voice-provider.ts';
import { openingAssignmentSummary, type VoiceAssignment } from '../lib/voice-reminders.ts';
import { readFileSync } from 'node:fs';

const destination = (process.argv[2] ?? process.env.TEST_PHONE_NUMBER ?? '').replace(/[\s().-]/g, '');
if (!/^\+[1-9]\d{7,14}$/.test(destination)) {
  throw new Error('Pass the destination in E.164 format, for example: npm run voice:test-call -- +16579338863');
}

const provider = createTelnyxVoiceProvider();
if (!provider) throw new Error('Set TELNYX_API_KEY, TELNYX_ASSISTANT_ID, and TELNYX_FROM_NUMBER.');

const scheduledAt = new Date(Date.now() + 60_000);
const deliveryId = `test${crypto.randomUUID().replaceAll('-', '')}`;
const fallbackAssignments: VoiceAssignment[] = [
  {
    userId: 'test-user',
    courseCode: 'CourseFlow',
    title: 'Confirm the nightly voice reminder test call works',
    dueAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    dueDateOnly: false,
    dueNote: 'This is test data, not a real homework assignment.',
    sourceUrl: null,
  },
];
const simulatedNow = process.env.TEST_SIMULATED_NOW ? new Date(process.env.TEST_SIMULATED_NOW) : new Date();
if (!Number.isFinite(simulatedNow.getTime())) throw new Error('TEST_SIMULATED_NOW must be an ISO timestamp.');
const dashboardAssignments = process.env.TEST_DASHBOARD_FILE
  ? (JSON.parse(readFileSync(process.env.TEST_DASHBOARD_FILE, 'utf8')) as {
      assignments?: Array<Partial<VoiceAssignment> & { status?: string }>;
    }).assignments
      ?.filter(item => item.status === 'open' && Number.isFinite(new Date(item.dueAt ?? '').getTime())
        && new Date(item.dueAt!).getTime() >= simulatedNow.getTime()
        && new Date(item.dueAt!).getTime() <= simulatedNow.getTime() + 7 * 24 * 60 * 60 * 1000)
      .sort((left, right) => new Date(left.dueAt!).getTime() - new Date(right.dueAt!).getTime())
      .map(item => ({
        userId: 'preview-user', courseCode: String(item.courseCode ?? 'Course'), title: String(item.title ?? 'Assignment'),
        dueAt: String(item.dueAt), dueDateOnly: Boolean(item.dueDateOnly), dueNote: String(item.dueNote ?? ''), sourceUrl: null,
      }))
  : null;
const assignments = dashboardAssignments ?? (process.env.TEST_ASSIGNMENTS_JSON
  ? JSON.parse(process.env.TEST_ASSIGNMENTS_JSON) as VoiceAssignment[]
  : fallbackAssignments);
if (!Array.isArray(assignments) || !assignments.length) throw new Error('TEST_ASSIGNMENTS_JSON must contain at least one assignment.');
const callDate = process.env.TEST_CALL_DATE
  || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
const scheduled = await provider.schedule({
  deliveryId,
  to: destination,
  scheduledAt,
  variables: {
    student_name: 'Dylan',
    assignments_json: JSON.stringify(assignments),
    assignment_count: String(assignments.length),
    opening_summary: openingAssignmentSummary(assignments, callDate),
    call_date: callDate,
    timezone: 'America/Los_Angeles',
  },
  metadata: { courseflow_delivery_id: deliveryId, courseflow_test_call: 'true' },
});

console.log(JSON.stringify({
  provider: scheduled.provider,
  providerEventId: scheduled.providerEventId,
  scheduledFor: scheduledAt.toISOString(),
  destination,
}, null, 2));
