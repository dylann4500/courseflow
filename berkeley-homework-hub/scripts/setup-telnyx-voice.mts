import { COURSEFLOW_VOICE_AGENT_GREETING, COURSEFLOW_VOICE_AGENT_INSTRUCTIONS } from '../lib/voice-agent-prompt.ts';

const apiKey = process.env.TELNYX_API_KEY?.trim();
if (!apiKey) throw new Error('Set TELNYX_API_KEY before running npm run voice:setup.');

const existingAssistantId = process.env.TELNYX_ASSISTANT_ID?.trim();
const response = await fetch(existingAssistantId
  ? `https://api.telnyx.com/v2/ai/assistants/${encodeURIComponent(existingAssistantId)}`
  : 'https://api.telnyx.com/v2/ai/assistants', {
  method: 'POST',
  headers: {
    authorization: `Bearer ${apiKey}`,
    'content-type': 'application/json',
    ...(!existingAssistantId ? { 'idempotency-key': 'courseflow-nightly-homework-assistant-v2' } : {}),
  },
  body: JSON.stringify({
    name: 'CourseFlow nightly homework check-in',
    description: 'Calls opted-in CourseFlow users about homework due in the next seven days.',
    instructions: COURSEFLOW_VOICE_AGENT_INSTRUCTIONS,
    greeting: COURSEFLOW_VOICE_AGENT_GREETING,
    enabled_features: ['telephony'],
    voice_settings: {
      voice: process.env.TELNYX_VOICE?.trim() || 'Telnyx.KokoroTTS.af_heart',
      voice_speed: 1,
    },
    // Lets the assistant end the call itself instead of waiting for the student or a timeout.
    tools: [{ type: 'hangup', hangup: { description: 'End the call after the recap and goodbye, when the student asks to stop, or when the conversation is finished.' } }],
    // Cost guardrails: a call ends after 5 minutes, after 30 seconds of silence,
    // or as soon as voicemail answers. The privacy policy promises no recordings.
    telephony_settings: {
      time_limit_secs: 300,
      user_idle_timeout_secs: 30,
      voicemail_detection: { on_voicemail_detected: { action: 'stop_assistant' } },
      recording_settings: { enabled: false },
    },
    dynamic_variables: {
      student_name: 'there',
      assignments_json: '[]',
      assignment_count: '0',
      opening_summary: 'No assignments are due soon.',
      call_date: 'today',
      timezone: 'America/Los_Angeles',
    },
    tags: ['courseflow', 'homework-reminder'],
  }),
});

const result = await response.json().catch(() => ({})) as {
  id?: string;
  data?: { id?: string };
  errors?: Array<{ detail?: string; title?: string }>;
};
const assistantId = result.id ?? result.data?.id;
if (!response.ok || !assistantId) {
  const detail = result.errors?.map(error => error.detail || error.title).filter(Boolean).join('; ');
  throw new Error(detail || `Telnyx returned ${response.status}.`);
}

console.log(existingAssistantId ? `CourseFlow voice assistant ${assistantId} was updated.` : 'CourseFlow voice assistant is ready. Add this server-side environment variable:');
if (!existingAssistantId) console.log(`TELNYX_ASSISTANT_ID=${assistantId}`);
