# Voice reminders

## Current zero-cost pilot

CourseFlow uses Vercel Hobby and Telnyx trial promotional credit. There is no
Twilio, OpenAI API, paid Vercel cron, QStash, or continuously running WebSocket
server in the active path.

```text
19:00 UTC daily
Vercel Hobby cron
        |
        v
/api/cron/voice
        |
        +-- open assignments due within seven days
        +-- Google Calendar free/busy, 8:00-9:15 p.m. Pacific
        +-- nearest free 15-minute slot to the user's preference
        |
        v
Telnyx AI scheduled event
        |
        v
Outbound conversational call at the selected evening time
```

The daily planner creates no event when the user has no upcoming open work, has
disabled voice reminders, has no verified destination number, every evening slot
is busy, or today's call was already scheduled. The database uniqueness key
`(user_id, call_date)` and the Telnyx idempotency key protect against duplicate
calls.

Assignment context is sent to Telnyx as per-call dynamic variables. Source URLs
are deliberately excluded. Course names, assignment titles, deadline fields,
and notes are treated as untrusted reference data by the assistant prompt. A
short, sanitized `opening_summary` is also generated for the fixed greeting so
the call immediately names the three nearest assignments before asking about the
soonest one.

## Phone verification flow

Production users verify their destination entirely inside Courseflow Settings:

1. Enter an E.164 mobile number and choose a preferred call time.
2. Courseflow asks Telnyx to send a one-time SMS code.
3. Enter the code and choose **Verify & turn on calls**.

Successful verification stores the number and a verification timestamp, then
enables calls in the same request. The daily planner only selects profiles with
that timestamp. A one-minute resend cooldown, five-code daily limit, 15-minute
code lifetime, and five-attempt limit reduce SMS abuse. Existing enabled beta
numbers are grandfathered by the schema migration because they were manually
verified before this self-service flow shipped.

## Configuration

The deployed application needs:

```text
CRON_SECRET=<at least 32 random characters>
TELNYX_API_KEY=KEY...
TELNYX_ASSISTANT_ID=assistant-...
TELNYX_FROM_NUMBER=+1...
```

Provision the assistant once with:

```bash
TELNYX_API_KEY=KEY... npm run voice:setup
```

After configuring all three Telnyx variables, schedule a real one-minute-ahead
smoke test through the same provider adapter used by production:

```bash
npm run voice:test-call -- +15105551234
```

To preview a future check-in with an authenticated dashboard export instead of
the fallback test assignment:

```bash
TEST_DASHBOARD_FILE=/path/to/dashboard.json \
TEST_SIMULATED_NOW=2026-09-22T03:30:00Z \
TEST_CALL_DATE=2026-09-21 \
npm run voice:test-call -- +15105551234
```

The preview includes only assignments that would still be open and due in the
seven days following the simulated instant. Source URLs are discarded before
the data is sent to Telnyx.

The command is idempotent and prints the assistant ID. The destination must be
an E.164 number that Telnyx permits the account to call; limited accounts require
it to be verified first. The initial local number is paid
from promotional credit; it is not a permanently free number. The destination
number and reminder preference are collected per user in CourseFlow Settings.

The relevant code boundaries are:

- `lib/voice-reminders.ts`: provider-independent eligibility, calendar, slot,
  deduplication, and assignment selection.
- `lib/voice-provider.ts`: the provider interface and Telnyx implementation.
- `lib/voice-agent-prompt.ts`: the reusable conversation policy provisioned on
  the Telnyx assistant.
- `lib/phone-verification.ts`: authenticated SMS verification, rate limits, and
  atomic opt-in after a successful code.
- `scripts/setup-telnyx-voice.mts`: one-time assistant provisioning.
- `app/api/cron/voice/route.ts`: authenticated daily planner entry point.

## Why there is no 15-minute cron

The first design polled every 15 minutes and initiated the call immediately.
That required Vercel Pro. Telnyx supports future AI call events, so the current
design chooses the evening slot in the morning and asks Telnyx to dispatch at
that precise timestamp. Vercel therefore runs only once per day.

The tradeoff is that a calendar change made after the morning planning run does
not move that night's call. If late calendar changes become common, use an
external free scheduler such as QStash to run the planner every 15 minutes, or
add a reconciliation job that cancels and recreates pending provider events.

## Switching providers later

Scheduling and provider delivery are intentionally separated. A replacement
implements `VoiceCallProvider.schedule()` and returns a provider event ID.
Eligibility, calendar selection, assignment filtering, and duplicate protection
remain unchanged.

### OpenAI Realtime plus a carrier

Use this when native speech-to-speech quality and tool calling justify paid API
usage. The provider adapter would schedule or initiate a carrier call, attach an
opaque CourseFlow delivery ID, and route the audio through SIP or a server-side
WebSocket bridge. Add a signed incoming-call webhook that loads assignment
context by delivery ID and configures the Realtime session. Never put assignment
details in SIP headers.

### ElevenLabs Agents

Provision one ElevenLabs agent with placeholders corresponding to the current
dynamic variables. The adapter schedules an outbound call through its supported
Twilio, Telnyx, or SIP integration and stores the returned call/event ID. The
free agent-minute allowance is suitable for testing, but the carrier and phone
number remain separate cost centers.

### Gemini Live or Hume EVI

These providers supply realtime audio rather than an integrated PSTN scheduler.
Keep the current CourseFlow planning layer, but add a carrier plus a stateful
audio bridge that holds both WebSocket connections for the duration of a call.
That bridge should run somewhere designed for long-lived connections rather than
inside a normal Vercel Function.

## Cost and operational boundary

The active pilot requires no payment method while Telnyx promotional credit
remains available, but it is not a permanent free production tier. Telnyx's
number-search API quoted the selected US local number at $1 up front and $1 per
month; those charges consume the promotional balance rather than a card. Voice
and AI usage consume the same balance. When the credit runs out, either fund the
same Telnyx account or swap the provider adapter; the application-facing
environment variables and planning code do not otherwise need to change.
Provider failures are retained in `voice_call_deliveries.last_error`, and a
later planner invocation may retry a delivery whose status is `failed`.
