import { createTelnyxVoiceProvider } from '../lib/voice-provider.ts';

const destination = (process.argv[2] ?? process.env.TEST_PHONE_NUMBER ?? '').replace(/[\s().-]/g, '');
if (!/^\+[1-9]\d{7,14}$/.test(destination)) {
  throw new Error('Pass the destination in E.164 format, for example: npm run voice:test-call -- +16579338863');
}

const provider = createTelnyxVoiceProvider();
if (!provider) throw new Error('Set TELNYX_API_KEY, TELNYX_ASSISTANT_ID, and TELNYX_FROM_NUMBER.');

const scheduledAt = new Date(Date.now() + 60_000);
const deliveryId = `test${crypto.randomUUID().replaceAll('-', '')}`;
const assignments = [
  {
    course: 'CourseFlow',
    title: 'Confirm the nightly voice reminder test call works',
    dueAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    dueDateOnly: false,
    dueNote: 'This is test data, not a real homework assignment.',
  },
];
const scheduled = await provider.schedule({
  deliveryId,
  to: destination,
  scheduledAt,
  variables: {
    student_name: 'Dylan',
    assignments_json: JSON.stringify(assignments),
    assignment_count: String(assignments.length),
    call_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date()),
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
